"""잘라 둔 알약 사진을 읽는 Dataset과 변환."""

from __future__ import annotations

import random
from collections import defaultdict
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFilter
from torch.utils.data import Dataset
from torchvision import transforms as T

from train.common import load_index

MEAN, STD = (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)
# 잘라 둔 사진(320px, 알약이 가운데 약 45%)을 돌려도 모서리 빈 곳이 안 보이게 가운데를 남긴다.
INNER = 226


def train_transform(size: int = 224) -> T.Compose:
    # 알약은 어느 방향으로든 놓이므로 360° 돌린다. 각인 글자가 거울상이 되므로 뒤집기는 하지 않고,
    # 색이 약을 가르는 중요한 단서라 색 변화는 약하게 준다.
    return T.Compose([
        T.RandomRotation(180, interpolation=T.InterpolationMode.BILINEAR),
        T.CenterCrop(INNER),
        T.RandomResizedCrop(size, scale=(0.6, 1.0), ratio=(0.9, 1.1)),
        T.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.1, hue=0.02),
        T.ToTensor(),
        T.Normalize(MEAN, STD),
    ])


def pill_mask(size: int, box: list[float], grow: float = 1.04, feather: float = 1.5) -> Image.Image:
    """알약 자리 마스크 (흰색 = 알약). 라벨에 윤곽선이 없어 상자에 꼭 맞는 둥근 모양으로 어림한다:
    정사각형 상자면 원, 긴 상자면 양 끝이 둥근 캡슐 모양. 알약이 잘리지 않게 조금 키우고 가장자리를 흐린다."""
    x0, y0, x1, y1 = box
    cx, cy, w, h = (x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) * grow, (y1 - y0) * grow
    mask = Image.new('L', (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2), radius=min(w, h) / 2,
                                           fill=255)
    return mask.filter(ImageFilter.GaussianBlur(feather)) if feather else mask


def random_background(size: int, rng: np.random.Generator) -> Image.Image:
    """책상·손바닥·천·종이를 흉내 낸 무작위 배경: 단색, 그라데이션, 얼룩 무늬 중 하나에 잔 노이즈."""
    base = rng.uniform(0, 255, 3)
    kind = rng.integers(3)
    if kind == 0:
        image = np.broadcast_to(base, (size, size, 3)).astype(np.float32)
    elif kind == 1:
        other = rng.uniform(0, 255, 3)
        angle = rng.uniform(0, 2 * np.pi)
        yy, xx = np.mgrid[0:size, 0:size] / size
        t = (np.cos(angle) * xx + np.sin(angle) * yy)
        t = (t - t.min()) / (t.max() - t.min() + 1e-6)
        image = base * (1 - t[..., None]) + other * t[..., None]
    else:
        cells = int(rng.integers(3, 24))
        blotch = Image.fromarray(rng.uniform(0, 255, (cells, cells, 3)).astype(np.uint8)).resize(
            (size, size), Image.Resampling.BICUBIC)
        image = base * 0.5 + np.asarray(blotch, np.float32) * 0.5
    image = image + rng.normal(0, rng.uniform(0, 12), (size, size, 1))
    return Image.fromarray(np.clip(image, 0, 255).astype(np.uint8))


def swap_background(image: Image.Image, box: list[float], rng: np.random.Generator) -> Image.Image:
    """알약 바깥을 무작위 배경으로 바꾼다. 데이터셋은 약마다 배경이 거의 하나라, 그대로 두면
    모델이 알약 대신 배경을 단서로 삼는다."""
    return Image.composite(image, random_background(image.width, rng), pill_mask(image.width, box))


def eval_transform(size: int = 224) -> T.Compose:
    return T.Compose([T.CenterCrop(INNER), T.Resize(size), T.ToTensor(), T.Normalize(MEAN, STD)])


class PillCrops(Dataset):
    def __init__(self, data_dir: Path, split: str, transform, limit_per_class: int | None = None, seed: int = 0,
                 swap_background: float = 0.0):
        index = load_index(data_dir)
        self.root = data_dir
        self.classes = index['classes']
        samples = [s for s in index['samples'] if s['split'] == split]
        if limit_per_class:
            by_label = defaultdict(list)
            for s in samples:
                by_label[s['label']].append(s)
            rng = random.Random(seed)
            samples = [s for group in by_label.values() for s in rng.sample(group, min(limit_per_class, len(group)))]
        self.samples = samples
        self.transform = transform
        self.swap = swap_background  # 이 확률로 배경을 바꾼다 (학습용)

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, i: int) -> tuple[torch.Tensor, int]:
        s = self.samples[i]
        image = Image.open(self.root / s['path']).convert('RGB')
        if self.swap and random.random() < self.swap:
            # DataLoader 작업자마다 random 시드가 달라 사진마다 다른 배경이 나온다.
            image = swap_background(image, s['box'], np.random.default_rng(random.getrandbits(64)))
        return self.transform(image), s['label']

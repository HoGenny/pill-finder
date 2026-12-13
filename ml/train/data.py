"""잘라 둔 알약 사진을 읽는 Dataset과 변환."""

from __future__ import annotations

import random
from collections import defaultdict
from pathlib import Path

import torch
from PIL import Image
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


def eval_transform(size: int = 224) -> T.Compose:
    return T.Compose([T.CenterCrop(INNER), T.Resize(size), T.ToTensor(), T.Normalize(MEAN, STD)])


class PillCrops(Dataset):
    def __init__(self, data_dir: Path, split: str, transform, limit_per_class: int | None = None, seed: int = 0):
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

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, i: int) -> tuple[torch.Tensor, int]:
        s = self.samples[i]
        image = Image.open(self.root / s['path']).convert('RGB')
        return self.transform(image), s['label']

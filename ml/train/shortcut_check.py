"""모델이 알약이 아니라 배경을 보고 맞히는지 확인한다.

이 데이터는 약 대부분이 배경 한 가지로만 찍혀 있어서, 모델이 배경 색으로 약을 가르는 지름길을 배울 수 있다.
평가 사진에서 (1) 알약 자리를 회색으로 가리고, (2) 알약 바깥을 회색으로, (3) 무작위 배경으로 바꾸고 정확도를 잰다.
(1)이 우연 수준(1/약 종류 수)에 가깝고 (2)·(3)이 원래와 비슷하면 알약을 보고 맞히는 것이다.

    cd ml && .venv/bin/python -m train.shortcut_check runs/pill200_mnv3l_e10
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import torch
from PIL import Image
from torch.utils.data import DataLoader

from train.common import DATA, ML
from train.data import PillCrops, eval_transform, pill_mask, random_background
from train.engine import build_model, pick_device, predict, topk_accuracy

GRAY = (128, 128, 128)
MODES = {
    'hide_pill': '알약을 가림 (배경만 보임)',
    'hide_background': '배경을 회색으로 (알약만 보임)',
    'new_background': '배경을 무작위로 바꿈 (낯선 배경)',
}


class Masked(PillCrops):
    """평가 사진의 알약 자리(라벨 상자로 어림한 둥근 모양) 또는 그 바깥을 바꾼다. 사진마다 늘 같은 결과가 나온다."""

    def __init__(self, data_dir: Path, transform, mode: str):
        super().__init__(data_dir, 'test', transform)
        self.mode = mode

    def __getitem__(self, i: int):
        s = self.samples[i]
        image = Image.open(self.root / s['path']).convert('RGB')
        mask = pill_mask(image.width, s['box'])
        if self.mode == 'hide_pill':
            image = Image.composite(Image.new('RGB', image.size, GRAY), image, mask)
        elif self.mode == 'hide_background':
            image = Image.composite(image, Image.new('RGB', image.size, GRAY), mask)
        else:
            image = Image.composite(image, random_background(image.width, np.random.default_rng(i)), mask)
        return self.transform(image), s['label']


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('run', type=Path)
    parser.add_argument('--data', type=Path, default=DATA / 'pill200')
    parser.add_argument('--workers', type=int, default=6)
    args = parser.parse_args()

    run = args.run if args.run.is_absolute() or args.run.exists() else ML / args.run
    device = pick_device()
    checkpoint = torch.load(run / 'best.pt', map_location=device)
    model = build_model(checkpoint['model'], checkpoint['num_classes'], pretrained=False)
    model.load_state_dict(checkpoint['state_dict'])
    model.to(device)
    print(f'우연 수준: 상위1 {1 / checkpoint["num_classes"]:.1%} · 상위5 {5 / checkpoint["num_classes"]:.1%}')
    for mode, label in MODES.items():
        dataset = Masked(args.data, eval_transform(checkpoint['size']), mode)
        acc = topk_accuracy(*predict(model, DataLoader(dataset, batch_size=128, num_workers=args.workers), device))
        print(f'{label}: 상위1 {acc["top1"]:.1%} · 상위5 {acc["top5"]:.1%}')


if __name__ == '__main__':
    main()

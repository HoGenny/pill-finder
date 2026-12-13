"""모델이 알약이 아니라 배경을 보고 맞히는지 확인한다.

이 데이터는 약 대부분이 배경 한 가지로만 찍혀 있어서, 모델이 배경 색으로 약을 가르는 지름길을 배울 수 있다.
평가 사진에서 (1) 알약 자리를 회색으로 가리고, (2) 알약 바깥(배경)을 회색으로 가리고 정확도를 잰다.
(1)이 우연 수준(1/약 종류 수)에 가깝고 (2)가 원래와 비슷하면 알약을 보고 맞히는 것이다.

    cd ml && .venv/bin/python -m train.shortcut_check runs/pill200_mnv3l_e10
"""

from __future__ import annotations

import argparse
from pathlib import Path

import torch
from PIL import Image, ImageDraw
from torch.utils.data import DataLoader

from train.common import DATA, ML, load_index
from train.data import PillCrops, eval_transform
from train.engine import build_model, pick_device, predict, topk_accuracy

GRAY = (128, 128, 128)


class Masked(PillCrops):
    """알약 자리(가운데 원) 또는 그 바깥을 회색으로 칠한다. 원 지름 = 자른 크기 / 잘라낸 배율 (+여유)."""

    def __init__(self, data_dir: Path, transform, mode: str):
        super().__init__(data_dir, 'test', transform)
        index = load_index(data_dir)
        self.diameter = index['size'] / index['margin'] * 1.1
        self.mode = mode

    def __getitem__(self, i: int):
        s = self.samples[i]
        image = Image.open(self.root / s['path']).convert('RGB')
        c, r = image.width / 2, self.diameter / 2
        if self.mode == 'hide_pill':
            ImageDraw.Draw(image).ellipse((c - r, c - r, c + r, c + r), fill=GRAY)
        else:
            mask = Image.new('L', image.size, 0)
            ImageDraw.Draw(mask).ellipse((c - r, c - r, c + r, c + r), fill=255)
            image = Image.composite(image, Image.new('RGB', image.size, GRAY), mask)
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
    for mode, label in [('hide_pill', '알약을 가림 (배경만 보임)'), ('hide_background', '배경을 가림 (알약만 보임)')]:
        dataset = Masked(args.data, eval_transform(checkpoint['size']), mode)
        acc = topk_accuracy(*predict(model, DataLoader(dataset, batch_size=128, num_workers=args.workers), device))
        print(f'{label}: 상위1 {acc["top1"]:.1%} · 상위5 {acc["top5"]:.1%}')


if __name__ == '__main__':
    main()

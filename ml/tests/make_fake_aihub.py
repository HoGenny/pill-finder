"""AI Hub 경구약제 데이터와 같은 구조의 작은 가짜 데이터를 만든다 (학습 코드가 끝까지 도는지 확인용).

진짜 데이터 없이 돌아간다. 약마다 색과 모양이 다른 도형을 18가지 촬영 조건으로 그린다.

    cd ml && .venv/bin/python tests/make_fake_aihub.py /tmp/fake-aihub
    cd ml && .venv/bin/python -m train.prepare --aihub-root /tmp/fake-aihub --bundles 1 --out /tmp/fake-pill
    cd ml && .venv/bin/python -m train.train --data /tmp/fake-pill --epochs 3 --batch 32 --run _fake

사전학습 가중치(약 20MB)는 처음 한 번 내려받는다. --no-pretrained 로 처음부터 학습하면 몇 에포크 만에는
BatchNorm 통계가 자리를 잡지 못해 검증 정확도가 한 종류만 고르는 수준에 머문다.
"""

from __future__ import annotations

import argparse
import io
import json
import random
import zipfile
from pathlib import Path

from PIL import Image, ImageDraw

DATASET_DIR = '166.약품식별 인공지능 개발을 위한 경구약제 이미지 데이터/01.데이터'
COLORS = [(240, 240, 235), (250, 200, 60), (220, 80, 70), (90, 140, 220), (120, 190, 110), (200, 120, 200),
          (250, 150, 80), (160, 110, 70)]
SIDES = ['앞면', '뒷면']
BACKGROUNDS = {'배경A': (40, 40, 45), '배경B': (170, 170, 175), '배경C': (60, 90, 150)}
LIGHTS = {'조명A': 1.0, '조명B': 0.8, '조명C': 1.15}
W, H = 244, 320


def draw(cls: int, side: str, background: tuple, light: float, rng: random.Random) -> tuple[Image.Image, list]:
    image = Image.new('RGB', (W, H), background)
    d = ImageDraw.Draw(image)
    w, h = rng.randint(50, 64), rng.randint(30, 44) if cls % 2 else rng.randint(50, 64)
    x, y = rng.randint(30, W - 30 - w), rng.randint(40, H - 40 - h)
    color = tuple(min(255, int(c * light)) for c in COLORS[cls % len(COLORS)])
    d.ellipse((x, y, x + w, y + h), fill=color)
    if side == '앞면' and cls % 3 == 0:
        d.line((x + w // 2, y + 4, x + w // 2, y + h - 4), fill=(30, 30, 30), width=2)  # 분할선
    return image, [x, y, w, h]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--classes', type=int, default=8)
    parser.add_argument('--per-condition', type=int, default=4)
    args = parser.parse_args()

    base = args.out / DATASET_DIR / '1.Training'
    label_zip = base / '라벨링데이터' / '단일경구약제 5000종' / 'TL_1_단일.zip'
    source_zip = base / '원천데이터' / '단일경구약제 5000종' / 'TS_1_단일.zip'
    label_zip.parent.mkdir(parents=True, exist_ok=True)
    source_zip.parent.mkdir(parents=True, exist_ok=True)
    rng = random.Random(0)
    count = 0
    with zipfile.ZipFile(label_zip, 'w') as labels, zipfile.ZipFile(source_zip, 'w') as sources:
        for cls in range(args.classes):
            code = f'K-{900000 + cls:06d}'
            for side in SIDES:
                for bg_name, bg in BACKGROUNDS.items():
                    for light_name, light in LIGHTS.items():
                        for k in range(args.per_condition):
                            stem = f'{code}_{SIDES.index(side)}_{bg_name}_{light_name}_{k}'
                            image, bbox = draw(cls, side, bg, light, rng)
                            buf = io.BytesIO()
                            image.save(buf, 'PNG')
                            sources.writestr(f'{code}/{stem}.png', buf.getvalue())
                            label = {
                                'images': [{'file_name': f'{stem}.png', 'width': W, 'height': H, 'drug_dir': side,
                                            'back_color': bg_name, 'light_color': light_name,
                                            'dl_mapping_code': code, 'item_seq': str(200000000 + cls),
                                            'dl_name': f'가짜약{cls}'}],
                                'annotations': [{'bbox': bbox, 'category_id': cls}],
                            }
                            labels.writestr(f'{code}_json/{stem}.json', json.dumps(label, ensure_ascii=False))
                            count += 1
    print(f'가짜 데이터 {args.classes}종 {count}장 → {args.out}')


if __name__ == '__main__':
    main()

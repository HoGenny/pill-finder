"""AI Hub 경구약제 라벨(zip)을 훑어 묶음별·약별 사진 수를 센다.

사진 묶음(TS_n_단일.zip)은 하나가 13~95GB라 다 받을 수 없다. 같은 번호의 라벨 묶음(TL_n_단일.zip)을 보면
그 사진 묶음에 어떤 약이 몇 장 들었는지 알 수 있으므로, 필요한 사진 묶음만 고르는 데 쓴다.

라벨은 압축을 풀지 않고 zip 안에서 바로 읽는다. 결과는 ml/data/aihub_inventory.json 에 저장하고
(데이터셋 내용이 들어 있으므로 git 에서 제외되는 ml/data/ 에 둔다), 화면에는 집계만 출력한다.

    python3 ml/scripts/aihub_inventory.py
"""

from __future__ import annotations

import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'ml' / 'data'
AIHUB = DATA / 'aihub' / '166.약품식별 인공지능 개발을 위한 경구약제 이미지 데이터' / '01.데이터'
OUT = DATA / 'aihub_inventory.json'
PILLS = ROOT / 'mobile' / 'src' / 'data' / 'pills.json'

SPLITS = {
    'train': AIHUB / '1.Training' / '라벨링데이터' / '단일경구약제 5000종',
    'val': AIHUB / '2.Validation' / '라벨링데이터' / '단일경구약제 5000종',
}

# 원천데이터(사진) 묶음 크기 (GB). AI Hub 파일 목록에서 옮겼다 (TS = 학습, VS = 검증).
SOURCE_GB = {
    'TS': {1: 92.22, 2: 91.73, 3: 93.49, 4: 90.87, 5: 92.61, 6: 94.47, 7: 91.13, 8: 94.50, 9: 90.68, 10: 93.05,
           11: 94.48, 12: 92.64, 13: 95.04, 14: 95.13, 15: 94.71, 16: 95.00, 17: 94.36, 18: 92.72, 19: 93.06,
           20: 91.41, 21: 42.07, 22: 36.90, 23: 44.28, 24: 28.49, 25: 33.93, 26: 31.39, 27: 26.02, 28: 24.45,
           29: 28.90, 30: 26.06, 31: 27.50, 32: 32.42, 33: 27.70, 34: 40.03, 35: 23.03, 36: 31.10, 37: 32.25,
           38: 18.15, 39: 22.01, 40: 29.87, 41: 21.38, 42: 23.37, 43: 20.03, 44: 35.45, 45: 25.11, 46: 17.31,
           47: 24.78, 48: 19.32, 49: 24.67, 50: 36.68, 51: 23.44, 52: 25.41, 53: 29.86, 54: 21.29, 55: 29.97,
           56: 27.81, 57: 21.82, 58: 24.27, 59: 28.60, 60: 34.08, 61: 24.21, 62: 33.06, 63: 24.50, 64: 27.29,
           65: 23.92, 66: 23.21, 67: 23.19, 68: 27.31, 69: 26.52, 70: 20.52, 71: 23.87, 72: 21.91, 73: 20.61,
           74: 23.44, 75: 21.74, 76: 16.83, 77: 24.23, 78: 26.32, 79: 24.63, 80: 23.97, 81: 13.46},
    'VS': {1: 19.11, 2: 23.30, 3: 20.14, 4: 27.28, 5: 21.07, 6: 21.64, 7: 18.99, 8: 22.29, 9: 30.65, 10: 24.34},
}

# 사진 파일 키 (aihubshell -filekey). 라벨 묶음 번호 n 의 사진 묶음 키.
SOURCE_KEY = {
    'TS': {**{n: 66162 + i for i, n in enumerate([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 1, 20, 21, 22, 23, 24, 25,
                                                   26, 27, 28, 29, 2, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 3, 40,
                                                   41, 42, 43, 44, 45, 46, 47, 48, 49, 4, 50, 51, 52, 53, 54, 55, 56,
                                                   57, 58, 59, 5, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 6, 70, 71,
                                                   72, 73, 74, 75, 76, 77, 78, 79, 7, 80, 81, 8, 9])}},
    'VS': {10: 66255, 1: 66256, 2: 66257, 3: 66258, 4: 66259, 5: 66260, 6: 66261, 7: 66262, 8: 66263, 9: 66264},
}


def scan_zip(path: Path) -> dict:
    """라벨 zip 하나에서 약 코드별 사진 수와 약 정보(이름, 품목일련번호)를 모은다."""
    counts: Counter[str] = Counter()
    info: dict[str, dict] = {}
    conditions: Counter[str] = Counter()
    with zipfile.ZipFile(path) as z:
        for name in z.namelist():
            if not name.endswith('.json'):
                continue
            image = json.loads(z.read(name))['images'][0]
            code = image['dl_mapping_code']
            counts[code] += 1
            conditions[f"{image.get('back_color')}|{image.get('light_color')}|{image.get('drug_dir')}"] += 1
            if code not in info:
                info[code] = {'name': image.get('dl_name'), 'item_seq': str(image.get('item_seq') or '')}
    return {'zip': path.name, 'counts': dict(counts), 'info': info, 'conditions': len(conditions)}


def bundle_no(zip_name: str) -> int:
    return int(re.match(r'[TV]L_(\d+)_', zip_name).group(1))


def main() -> None:
    zips = [(split, p) for split, folder in SPLITS.items() for p in sorted(folder.glob('*.zip'))]
    if not zips:
        sys.exit(f'라벨 zip 이 없습니다: {AIHUB}')
    with ProcessPoolExecutor() as pool:
        results = list(pool.map(scan_zip, [p for _, p in zips]))

    app_ids = {str(p['id']) for p in json.loads(PILLS.read_text())}
    bundles = []
    drugs: dict[str, dict] = defaultdict(lambda: {'train': 0, 'val': 0, 'bundles': []})
    for (split, _), r in zip(zips, results):
        n = bundle_no(r['zip'])
        kind = 'TS' if split == 'train' else 'VS'
        bundles.append({
            'split': split, 'label_zip': r['zip'], 'source': f'{kind}_{n}', 'source_key': SOURCE_KEY[kind][n],
            'source_gb': SOURCE_GB[kind][n], 'drugs': len(r['counts']), 'images': sum(r['counts'].values()),
            'conditions': r['conditions'],
        })
        for code, c in r['counts'].items():
            d = drugs[code]
            d[split] += c
            d['bundles'].append(f'{kind}_{n}')
            d.update(r['info'][code])
    for d in drugs.values():
        d['in_app'] = d['item_seq'] in app_ids

    OUT.write_text(json.dumps({'bundles': bundles, 'drugs': drugs}, ensure_ascii=False, indent=1))

    # 화면에는 집계만 출력한다.
    train = [b for b in bundles if b['split'] == 'train']
    val = [b for b in bundles if b['split'] == 'val']
    print(f"약 종류: {len(drugs)} (앱 약 데이터와 품목일련번호가 맞는 것 {sum(d['in_app'] for d in drugs.values())})")
    print(f"학습 사진: {sum(b['images'] for b in train):,}장 / 검증 사진: {sum(b['images'] for b in val):,}장")
    split_drugs = Counter((d['train'] > 0, d['val'] > 0) for d in drugs.values())
    print(f"학습에만 {split_drugs[(True, False)]}종, 검증에만 {split_drugs[(False, True)]}종, 둘 다 {split_drugs[(True, True)]}종")
    multi = sum(1 for d in drugs.values() if len(d['bundles']) > 1)
    print(f"여러 묶음에 나뉜 약: {multi}종")
    print('\n묶음  GB    약 종류  사진 수  장/종  GB/종  촬영조건')
    for b in sorted(bundles, key=lambda b: (b['split'], b['source_gb'] / max(b['drugs'], 1))):
        per = b['images'] / max(b['drugs'], 1)
        print(f"{b['source']:<6}{b['source_gb']:>6.1f}{b['drugs']:>8}{b['images']:>9}{per:>7.0f}"
              f"{b['source_gb'] / max(b['drugs'], 1):>7.2f}{b['conditions']:>8}")
    print(f'\n저장: {OUT.relative_to(ROOT)}')


if __name__ == '__main__':
    main()

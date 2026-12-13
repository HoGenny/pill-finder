"""다음에 받을 AI Hub 사진 묶음(TS_n_단일.zip)을 고른다: 많이 쓰는 약이 GB당 가장 많이 든 묶음부터.

AI Hub 사진 묶음은 하나에 약 50종씩 들어 있고 크기가 13~95GB라, 약을 골라 받을 수 없고 묶음째 받아야 한다.
그래서 "어떤 약이 흔한가"를 점수로 매기고, 묶음마다 (점수 합 ÷ GB)가 큰 순서로 예산만큼 고른다.

흔함 점수 (공개 처방 통계를 품목 단위로 받을 수 없어 대신 쓰는 값)
    같은 성분 조합으로 지금 팔리는 제품(식약처 낱알식별 목록)이 몇 개인지. 많이 쓰는 성분일수록 복제약이 많다
    (아세트아미노펜, 암로디핀, 아토르바스타틴 등). 한 성분이 점수를 독차지하지 않게 제곱근을 쓴다.
    이 값은 "성분이 흔한가"라서 같은 성분의 오리지널(타이레놀)과 복제약을 구별하지 못한다. 집에 흔한 상표약이
    든 묶음은 따로 --extra 로 넣는다 (아래 FAMOUS로 어느 묶음에 있는지 보여 준다).

    python3 ml/scripts/pick_bundles.py                    # 기본: 예산 400GB, 상표약 묶음 3개 포함, 검증 묶음(VS) 제외
    python3 ml/scripts/pick_bundles.py --budget 300 --extra TS_21,TS_3

필요한 것: ml/data/aihub_inventory.json (scripts/aihub_inventory.py), ml/data/ingredients_raw.json (scripts/fetch_dur.py),
mobile/src/data/pills.json. 결과는 ml/data/next_bundles.json (데이터셋 내용이라 git 제외). 화면에는 묶음 단위만 낸다.
"""

from __future__ import annotations

import argparse
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'ml' / 'data'
PILLS = ROOT / 'mobile' / 'src' / 'data' / 'pills.json'
RECOGNIZABLE = ROOT / 'mobile' / 'src' / 'data' / 'recognizable.json'

# 집에 흔히 있는 상표약 (이름 일부). 묶음을 고르는 데 쓰지 않고, 어느 묶음에 있는지 보여 주기만 한다.
FAMOUS = ['타이레놀', '게보린', '펜잘', '이지엔6', '부루펜', '낙센', '베아제', '훼스탈', '인사돌', '아로나민', '삐콤',
          '비맥스', '임팩타민', '벤포벨', '우루사', '지르텍', '액티피드', '둘코락스', '마그밀', '알마겔', '훼로바',
          '노바스크', '리피토', '크레스토', '다이아벡스', '글루코파지', '플라빅스', '아모잘탄', '엑스포지', '디오반',
          '코자', '올메텍', '글리아티린', '아보다트', '스트렙실']


def drug_scores(pills: dict[str, dict]) -> dict[str, float]:
    """품목기준코드 → 흔함 점수 (같은 성분 조합 제품 수의 제곱근)."""
    ingredients: dict[str, set[str]] = defaultdict(set)
    for row in json.loads((DATA / 'ingredients_raw.json').read_text()):
        if row.get('MTRAL_CODE'):
            ingredients[row['ITEM_SEQ']].add(row['MTRAL_CODE'])
    combos = Counter(frozenset(ingredients[i]) for i in pills if ingredients.get(i))
    return {i: math.sqrt(combos[frozenset(ingredients[i])]) for i in pills if ingredients.get(i)}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--budget', type=float, default=400, help='새로 받을 사진 묶음 크기 합 (GB)')
    # 기본으로 넣는 작은 상표약 묶음: TS_21(부루펜·삐콤·액티피드·우루사·인사돌), TS_50(디오반·엑스포지·코자·플라빅스),
    # TS_44(리피토·크레스토·아보다트). 빼려면 --extra ''
    parser.add_argument('--extra', default='TS_21,TS_50,TS_44', help='꼭 넣을 묶음 (쉼표로). 예산에 포함된다')
    parser.add_argument('--with-val', action='store_true',
                        help='검증 묶음(VS)도 학습에 쓴다. 기본은 빼 둔다 (처음 보는 약 평가용으로 남김)')
    args = parser.parse_args()

    inventory = json.loads((DATA / 'aihub_inventory.json').read_text())
    pills = {p['id']: p for p in json.loads(PILLS.read_text())}
    scores = drug_scores(pills)
    have = set(json.loads(RECOGNIZABLE.read_text()))  # 지금 모델이 아는 약

    bundles = {}
    for b in inventory['bundles']:
        drugs = [d for d in inventory['drugs'].values()
                 if b['source'] in d['bundles'] and d['in_app'] and d['item_seq'] in pills]
        bundles[b['source']] = {
            'split': b['split'], 'gb': b['source_gb'], 'zip': f"{b['source']}_단일.zip", 'filekey': b['source_key'],
            'item_seqs': [d['item_seq'] for d in drugs],
            'score': sum(scores.get(d['item_seq'], 0) for d in drugs),
            'famous': sorted({f for f in FAMOUS for d in drugs if f in d['name']}),
            'have': all(d['item_seq'] in have for d in drugs) and bool(drugs),
        }

    owned = [k for k, b in bundles.items() if b['have']]
    total = sum(b['score'] for b in bundles.values())
    extra = [k.strip() for k in args.extra.split(',') if k.strip()]
    for k in extra:
        if k not in bundles:
            raise SystemExit(f'{k} 라는 묶음이 없어요.')
    candidates = sorted(
        (k for k, b in bundles.items() if not b['have'] and k not in extra and (args.with_val or b['split'] == 'train')),
        key=lambda k: -bundles[k]['score'] / bundles[k]['gb'])

    picked, gb = list(extra), sum(bundles[k]['gb'] for k in extra)
    for k in candidates:
        if gb + bundles[k]['gb'] <= args.budget:
            picked.append(k)
            gb += bundles[k]['gb']

    kinds = sum(len(bundles[k]['item_seqs']) for k in owned + picked)
    share = sum(bundles[k]['score'] for k in owned + picked) / total
    now = sum(bundles[k]['score'] for k in owned) / total
    print(f'지금: 묶음 {len(owned)}개 · {sum(len(bundles[k]["item_seqs"]) for k in owned)}종 · 흔함 점수 {now:.1%}')
    print(f'고른 뒤: 묶음 {len(owned) + len(picked)}개 · {kinds}종 · 흔함 점수 {share:.1%} · 새로 받을 {gb:.0f}GB\n')
    print('받을 순서 (효율 높은 순, --extra는 맨 앞)')
    for k in picked:
        b = bundles[k]
        note = f" · {', '.join(b['famous'])}" if b['famous'] else ''
        print(f"  {b['zip']:16} {b['gb']:5.1f}GB  {len(b['item_seqs']):2}종  효율 {b['score'] / b['gb']:4.1f}{note}")

    famous_left = sorted(((k, b) for k, b in bundles.items() if b['famous'] and k not in picked and not b['have']),
                         key=lambda kb: -len(kb[1]['famous']))[:6]
    if famous_left:
        print('\n안 고른 묶음 중 흔한 상표약이 많은 곳 (--extra 로 넣을 수 있음)')
        for k, b in famous_left:
            print(f"  {b['zip']:16} {b['gb']:5.1f}GB  {', '.join(b['famous'])}")

    # 디스크가 모자라지 않게 약 100GB씩 받아 자르고(train.prepare) 원본 zip을 지운다
    batches, size = [[]], 0.0
    for k in picked:
        if batches[-1] and size + bundles[k]['gb'] > 100:
            batches.append([])
            size = 0.0
        batches[-1].append(k)
        size += bundles[k]['gb']
    print('\n내려받기 묶음 (AI Hub filekey, 한 번에 한 줄씩 받고 자른 뒤 zip 지우기)')
    for i, batch in enumerate(batches, 1):
        keys = ','.join(str(bundles[k]['filekey']) for k in batch)
        print(f"  {i}차 {sum(bundles[k]['gb'] for k in batch):4.0f}GB  -filekey {keys}")

    numbers = ' '.join(k.split('_')[1] for k in owned + picked if k.startswith('TS_'))
    print(f'\n각 차수를 받은 뒤: cd ml && .venv/bin/python -m train.prepare --bundles {numbers} --out data/pill1000')
    print('  (아직 안 받은 묶음은 건너뛰고, 잘라 둔 뒤 zip을 지운 묶음은 잘라 둔 사진을 그대로 쓴다)')
    if any(k.startswith('VS_') for k in picked):
        print('  VS 묶음은 train.prepare가 아직 읽지 못한다 (검증 라벨 폴더). 쓰려면 prepare를 고쳐야 한다.')

    out = DATA / 'next_bundles.json'
    out.write_text(json.dumps({'budget_gb': args.budget, 'owned': owned, 'picked': picked,
                               'bundles': {k: bundles[k] for k in owned + picked}}, ensure_ascii=False, indent=1))
    print(f'\n저장: {out.relative_to(ROOT)}')


if __name__ == '__main__':
    main()

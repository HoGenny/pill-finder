"""학습한 모델을 평가 데이터로 자세히 잰다: 전체, 촬영 조건별, 가장 많이 틀린 약.

    cd ml && .venv/bin/python -m train.evaluate runs/20261213-1500_mobilenet_v3_large
    cd ml && .venv/bin/python -m train.evaluate runs/... --split val

결과는 화면과 <run>/eval_<split>.json 에 남긴다. 사진은 출력하지 않는다.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

import torch
from torch.utils.data import DataLoader

from train.common import DATA, ML
from train.data import PillCrops, eval_transform
from train.engine import build_model, pick_device, predict, topk_accuracy


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('run', type=Path, help='학습 결과 폴더 (ml/runs/...)')
    parser.add_argument('--data', type=Path, default=DATA / 'pill200')
    parser.add_argument('--split', choices=['val', 'test'], default='test')
    parser.add_argument('--checkpoint', default='best.pt')
    parser.add_argument('--workers', type=int, default=6)
    parser.add_argument('--device', default='auto')
    args = parser.parse_args()

    run = args.run if args.run.is_absolute() or args.run.exists() else ML / args.run
    device = pick_device(args.device)
    checkpoint = torch.load(run / args.checkpoint, map_location=device)
    model = build_model(checkpoint['model'], checkpoint['num_classes'], pretrained=False)
    model.load_state_dict(checkpoint['state_dict'])
    model.to(device)

    dataset = PillCrops(args.data, args.split, eval_transform(checkpoint['size']))
    loader = DataLoader(dataset, batch_size=128, num_workers=args.workers)
    labels, tops = predict(model, loader, device)
    overall = topk_accuracy(labels, tops)

    # 촬영 조건별 (조건 이름은 데이터셋 값이라 번호로만 보여 준다)
    by_condition = defaultdict(list)
    for i, s in enumerate(dataset.samples):
        by_condition[s['condition']].append(i)
    conditions = {}
    for n, (key, idx) in enumerate(sorted(by_condition.items()), 1):
        conditions[key] = {**topk_accuracy(labels[idx], tops[idx]), 'images': len(idx)}
        print(f'  조건 {n}: 상위1 {conditions[key]["top1"]:.1%} · 상위5 {conditions[key]["top5"]:.1%}'
              f' ({len(idx):,}장)')

    # 가장 많이 틀린 약과 무엇으로 헷갈렸는지
    classes = checkpoint['classes']
    wrong = Counter()
    confused = defaultdict(Counter)
    total = Counter(labels.tolist())
    for y, top in zip(labels.tolist(), tops[:, 0].tolist()):
        if y != top:
            wrong[y] += 1
            confused[y][top] += 1
    worst = []
    for y, n in wrong.most_common(10):
        other, times = confused[y].most_common(1)[0]
        worst.append({'code': classes[y]['code'], 'name': classes[y]['name'], 'error_rate': n / total[y],
                      'confused_with': classes[other]['name'], 'times': times})

    print(f'{args.split}: 상위1 {overall["top1"]:.1%} · 상위5 {overall["top5"]:.1%} ({len(dataset):,}장, {len(classes)}종)')
    if worst:
        print('가장 많이 틀린 약:')
        for w in worst:
            print(f'  {w["name"]}: {w["error_rate"]:.0%} 틀림, 주로 {w["confused_with"]}(으)로 ({w["times"]}번)')
    result = {'split': args.split, 'overall': overall, 'conditions': conditions, 'worst': worst}
    (run / f'eval_{args.split}.json').write_text(json.dumps(result, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()

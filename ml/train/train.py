"""사전학습된 작은 이미지 모델을 알약 사진으로 미세조정한다.

    cd ml && .venv/bin/python -m train.train                                  # 기본: pill200, MobileNetV3-Large
    cd ml && .venv/bin/python -m train.train --epochs 1 --limit-per-class 20  # 빠르게 돌아가는지만 확인

매 에포크마다 검증 데이터(학습 때 안 쓴 배경·조명 조합)로 상위 1개·5개 정확도를 재서 가장 좋은 모델을 남기고,
끝나면 그 모델로 평가 데이터를 한 번 잰다. 결과: ml/runs/<이름>/ (best.pt, log.csv, metrics.json)
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import time
from datetime import datetime
from pathlib import Path

import torch
from torch import nn
from torch.utils.data import DataLoader

from train.common import DATA, RUNS
from train.data import PillCrops, eval_transform, train_transform
from train.engine import MODELS, build_model, pick_device, predict, topk_accuracy


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--data', type=Path, default=DATA / 'pill200')
    parser.add_argument('--model', choices=MODELS, default='mobilenet_v3_large')
    parser.add_argument('--epochs', type=int, default=10)
    parser.add_argument('--batch', type=int, default=64)
    parser.add_argument('--lr', type=float, default=1e-3)
    parser.add_argument('--weight-decay', type=float, default=0.05)
    parser.add_argument('--size', type=int, default=224)
    parser.add_argument('--workers', type=int, default=6)
    parser.add_argument('--swap-background', type=float, default=0.8,
                        help='학습 사진의 알약 바깥을 무작위 배경으로 바꿀 확률 (0이면 끔)')
    parser.add_argument('--limit-per-class', type=int, help='약 하나당 학습 사진 수 제한 (빠른 확인용)')
    parser.add_argument('--no-pretrained', action='store_true', help='사전학습 가중치 없이 (오프라인 확인용)')
    parser.add_argument('--device', default='auto')
    parser.add_argument('--seed', type=int, default=0)
    parser.add_argument('--run', help='결과 폴더 이름 (기본: 날짜_모델)')
    args = parser.parse_args()

    random.seed(args.seed)
    torch.manual_seed(args.seed)
    device = pick_device(args.device)
    run_dir = RUNS / (args.run or f'{datetime.now():%Y%m%d-%H%M}_{args.model}')
    run_dir.mkdir(parents=True, exist_ok=True)

    train_set = PillCrops(args.data, 'train', train_transform(args.size), args.limit_per_class, args.seed,
                          args.swap_background)
    val_set = PillCrops(args.data, 'val', eval_transform(args.size))
    test_set = PillCrops(args.data, 'test', eval_transform(args.size))
    num_classes = len(train_set.classes)
    loader_args = {'batch_size': args.batch, 'num_workers': args.workers, 'persistent_workers': args.workers > 0}
    train_loader = DataLoader(train_set, shuffle=True, drop_last=len(train_set) > args.batch, **loader_args)
    val_loader = DataLoader(val_set, **loader_args)
    test_loader = DataLoader(test_set, **loader_args)
    print(f'{num_classes}종 · 학습 {len(train_set):,} · 검증 {len(val_set):,} · 평가 {len(test_set):,}장 · {device}')

    model = build_model(args.model, num_classes, pretrained=not args.no_pretrained).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.weight_decay)
    steps = args.epochs * len(train_loader)
    scheduler = torch.optim.lr_scheduler.OneCycleLR(optimizer, max_lr=args.lr, total_steps=steps, pct_start=0.1)
    criterion = nn.CrossEntropyLoss(label_smoothing=0.1)

    config = {**vars(args), 'data': str(args.data), 'num_classes': num_classes, 'device': str(device)}
    (run_dir / 'config.json').write_text(json.dumps(config, ensure_ascii=False, indent=1))
    log = (run_dir / 'log.csv').open('w', newline='')
    writer = csv.writer(log)
    writer.writerow(['epoch', 'train_loss', 'train_top1', 'val_top1', 'val_top5', 'seconds'])

    best = -1.0
    for epoch in range(1, args.epochs + 1):
        model.train()
        start, seen, loss_sum, correct = time.time(), 0, 0.0, 0
        for step, (images, labels) in enumerate(train_loader, 1):
            images, labels = images.to(device), labels.to(device)
            logits = model(images)
            loss = criterion(logits, labels)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            scheduler.step()
            seen += len(labels)
            loss_sum += loss.item() * len(labels)
            correct += (logits.argmax(1) == labels).sum().item()
            if step % 50 == 0:
                print(f'  에포크 {epoch} {step}/{len(train_loader)} 손실 {loss_sum / seen:.3f}'
                      f' ({seen / (time.time() - start):.0f}장/초)', flush=True)

        val = topk_accuracy(*predict(model, val_loader, device))
        seconds = time.time() - start
        print(f'에포크 {epoch}/{args.epochs}: 학습 손실 {loss_sum / seen:.3f} · 학습 정확도 {correct / seen:.1%}'
              f' · 검증 상위1 {val["top1"]:.1%} · 상위5 {val["top5"]:.1%} ({seconds / 60:.1f}분)', flush=True)
        writer.writerow([epoch, f'{loss_sum / seen:.4f}', f'{correct / seen:.4f}', f'{val["top1"]:.4f}',
                         f'{val["top5"]:.4f}', f'{seconds:.0f}'])
        log.flush()
        checkpoint = {'model': args.model, 'num_classes': num_classes, 'size': args.size,
                      'classes': train_set.classes, 'state_dict': model.state_dict(), 'epoch': epoch, 'val': val}
        torch.save(checkpoint, run_dir / 'last.pt')
        if val['top1'] > best:
            best = val['top1']
            torch.save(checkpoint, run_dir / 'best.pt')
    log.close()

    best_checkpoint = torch.load(run_dir / 'best.pt', map_location=device)
    model.load_state_dict(best_checkpoint['state_dict'])
    test = topk_accuracy(*predict(model, test_loader, device))
    metrics = {'best_epoch': best_checkpoint['epoch'], 'val': best_checkpoint['val'], 'test': test}
    (run_dir / 'metrics.json').write_text(json.dumps(metrics, indent=1))
    print(f'평가 (에포크 {best_checkpoint["epoch"]} 모델): 상위1 {test["top1"]:.1%} · 상위5 {test["top5"]:.1%} → {run_dir}')


if __name__ == '__main__':
    main()

"""학습한 모델을 아이폰용 Core ML 모델로 바꾸고, 바꾼 모델이 PyTorch와 같은 답을 내는지 확인한다.

    cd ml && .venv/bin/python -m train.export_coreml runs/pill200_mnv3l_bgswap

만드는 것
- <run>/PillClassifier.mlpackage   Core ML 모델 (입력: 224×224 컬러 사진, 출력: 품목기준코드별 확률)
- mobile/modules/pill-classifier/ios/PillClassifier.mlmodelc   앱에 넣는 컴파일한 모델 (저장소에 올리지 않는다)
- mobile/src/data/recognizable.json   모델이 알아보는 약의 품목기준코드 목록

사진 정규화(평균·표준편차)를 모델 안에 넣어서, 앱은 사진을 224×224로 줄여 넘기기만 하면 된다.
라벨은 품목기준코드(ITEM_SEQ)라 앱의 약 목록(pills.json의 id)과 바로 맞춰진다.

확인: 평가 데이터(test)에서 PyTorch와 Core ML의 1순위가 얼마나 같은지, 각각의 정확도를 출력한다. 사진은 출력하지 않는다.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
from pathlib import Path

import coremltools as ct
import numpy as np
import torch
from PIL import Image
from torch import nn
from torchvision import transforms as T

from train.common import DATA, ML, load_index
from train.data import INNER, MEAN, STD, eval_transform
from train.engine import build_model

APP_MODEL = ML.parent / 'mobile' / 'modules' / 'pill-classifier' / 'ios' / 'PillClassifier.mlmodelc'
# 모델이 알아보는 약의 품목기준코드 목록. 앱이 "몇 종을 알아보는지" 보여 주는 데 쓴다 (코드만 있어 저장소에 올려도 된다).
APP_LABELS = ML.parent / 'mobile' / 'src' / 'data' / 'recognizable.json'


class WithNormalize(nn.Module):
    """0~255 RGB 사진을 받아 학습 때와 같이 정규화한 뒤 확률을 낸다."""

    def __init__(self, model: nn.Module):
        super().__init__()
        self.model = model
        self.register_buffer('mean', torch.tensor(MEAN).view(1, 3, 1, 1) * 255)
        self.register_buffer('std', torch.tensor(STD).view(1, 3, 1, 1) * 255)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return torch.softmax(self.model((x - self.mean) / self.std), dim=1)


def convert(checkpoint: dict, out: Path) -> ct.models.MLModel:
    size = checkpoint['size']
    model = build_model(checkpoint['model'], checkpoint['num_classes'], pretrained=False)
    model.load_state_dict(checkpoint['state_dict'])
    wrapped = WithNormalize(model).eval()
    traced = torch.jit.trace(wrapped, torch.rand(1, 3, size, size) * 255)
    labels = [c['item_seq'] for c in checkpoint['classes']]
    mlmodel = ct.convert(
        traced,
        inputs=[ct.ImageType(name='image', shape=(1, 3, size, size), color_layout=ct.colorlayout.RGB)],
        classifier_config=ct.ClassifierConfig(labels),
        minimum_deployment_target=ct.target.iOS16,
        compute_precision=ct.precision.FLOAT16,
    )
    mlmodel.short_description = f'알약 {len(labels)}종 분류 ({checkpoint["model"]}). 라벨은 식약처 품목기준코드.'
    mlmodel.author = 'AI Hub(NIA) 경구약제 이미지 데이터로 학습'
    if out.exists():
        shutil.rmtree(out)
    mlmodel.save(str(out))
    return mlmodel


def check(checkpoint: dict, mlmodel: ct.models.MLModel, data: Path, limit: int) -> dict:
    """평가 데이터에서 PyTorch와 Core ML 결과를 비교한다 (집계만 낸다)."""
    index = load_index(data)
    samples = [s for s in index['samples'] if s['split'] == 'test']
    rng = np.random.default_rng(0)
    if limit and len(samples) > limit:
        samples = [samples[i] for i in rng.choice(len(samples), limit, replace=False)]

    size = checkpoint['size']
    model = build_model(checkpoint['model'], checkpoint['num_classes'], pretrained=False)
    model.load_state_dict(checkpoint['state_dict'])
    model.eval()
    to_tensor = eval_transform(size)
    to_image = T.Compose([T.CenterCrop(INNER), T.Resize(size)])
    labels = [c['item_seq'] for c in checkpoint['classes']]

    same = torch_hit = coreml_hit = coreml_top5 = 0
    for s in samples:
        image = Image.open(data / s['path']).convert('RGB')
        with torch.no_grad():
            torch_top = model(to_tensor(image).unsqueeze(0)).argmax(1).item()
        out = mlmodel.predict({'image': to_image(image)})
        probs = next(v for v in out.values() if isinstance(v, dict))
        ranked = sorted(probs, key=probs.get, reverse=True)
        coreml_top = labels.index(ranked[0])
        same += coreml_top == torch_top
        torch_hit += torch_top == s['label']
        coreml_hit += coreml_top == s['label']
        coreml_top5 += labels[s['label']] in ranked[:5]
    n = len(samples)
    return {'samples': n, 'same_top1': same / n, 'torch_top1': torch_hit / n, 'coreml_top1': coreml_hit / n,
            'coreml_top5': coreml_top5 / n}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('run', type=Path, help='학습 결과 폴더 (ml/runs/...)')
    parser.add_argument('--data', type=Path, default=DATA / 'pill200')
    parser.add_argument('--checkpoint', default='best.pt')
    parser.add_argument('--check', type=int, default=2000, help='비교에 쓸 평가 사진 수 (0이면 전부)')
    args = parser.parse_args()

    run = args.run if args.run.is_absolute() or args.run.exists() else ML / args.run
    checkpoint = torch.load(run / args.checkpoint, map_location='cpu')
    package = run / 'PillClassifier.mlpackage'
    mlmodel = convert(checkpoint, package)
    print(f'만들었어요: {package}')

    # 앱에 넣을 컴파일한 모델
    APP_MODEL.parent.mkdir(parents=True, exist_ok=True)
    if APP_MODEL.exists():
        shutil.rmtree(APP_MODEL)
    subprocess.run(['xcrun', 'coremlcompiler', 'compile', str(package), str(APP_MODEL.parent)], check=True,
                   stdout=subprocess.DEVNULL)
    size_mb = sum(f.stat().st_size for f in APP_MODEL.rglob('*') if f.is_file()) / 1e6
    print(f'앱에 넣었어요: {APP_MODEL} ({size_mb:.1f}MB)')
    APP_LABELS.write_text(json.dumps([c['item_seq'] for c in checkpoint['classes']]) + '\n')

    if args.check:
        result = check(checkpoint, mlmodel, args.data, args.check)
        (run / 'coreml_check.json').write_text(json.dumps(result, ensure_ascii=False, indent=1))
        print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()

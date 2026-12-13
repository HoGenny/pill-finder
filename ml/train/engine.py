"""모델 만들기, 장치 고르기, 정확도 재기."""

from __future__ import annotations

import torch
from torch import nn
from torchvision import models

# 휴대폰에서 돌릴 작은 모델 위주. 이름 → (만드는 함수, ImageNet 사전학습 가중치)
MODELS = {
    'mobilenet_v3_large': (models.mobilenet_v3_large, models.MobileNet_V3_Large_Weights.IMAGENET1K_V2),
    'mobilenet_v3_small': (models.mobilenet_v3_small, models.MobileNet_V3_Small_Weights.IMAGENET1K_V1),
    'efficientnet_b0': (models.efficientnet_b0, models.EfficientNet_B0_Weights.IMAGENET1K_V1),
    'resnet50': (models.resnet50, models.ResNet50_Weights.IMAGENET1K_V2),  # 비교용 (휴대폰엔 큼)
}


def build_model(name: str, num_classes: int, pretrained: bool = True) -> nn.Module:
    make, weights = MODELS[name]
    model = make(weights=weights if pretrained else None)
    # 마지막 분류 층만 약 종류 수에 맞게 바꾼다.
    if name.startswith('mobilenet'):
        model.classifier[-1] = nn.Linear(model.classifier[-1].in_features, num_classes)
    elif name.startswith('efficientnet'):
        model.classifier[-1] = nn.Linear(model.classifier[-1].in_features, num_classes)
    else:
        model.fc = nn.Linear(model.fc.in_features, num_classes)
    return model


def pick_device(name: str = 'auto') -> torch.device:
    if name != 'auto':
        return torch.device(name)
    if torch.backends.mps.is_available():
        return torch.device('mps')  # Apple GPU
    if torch.cuda.is_available():
        return torch.device('cuda')
    return torch.device('cpu')


@torch.no_grad()
def predict(model: nn.Module, loader, device: torch.device, k: int = 5) -> tuple[torch.Tensor, torch.Tensor]:
    """(정답 [N], 상위 k개 예측 [N, k])"""
    model.eval()
    labels, tops = [], []
    for images, y in loader:
        logits = model(images.to(device))
        tops.append(logits.topk(min(k, logits.shape[1]), dim=1).indices.cpu())
        labels.append(y)
    return torch.cat(labels), torch.cat(tops)


def topk_accuracy(labels: torch.Tensor, tops: torch.Tensor) -> dict[str, float]:
    hit = tops == labels[:, None]
    return {'top1': hit[:, 0].float().mean().item(), 'top5': hit.any(dim=1).float().mean().item()}

"""학습 코드 공용: 경로, 데이터 목록 읽기, 촬영 조건으로 학습·검증·평가 나누기."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ML = ROOT / 'ml'
DATA = ML / 'data'
RUNS = ML / 'runs'
AIHUB_ROOT = DATA / 'aihub'
DATASET_DIR = '166.약품식별 인공지능 개발을 위한 경구약제 이미지 데이터/01.데이터'
LABEL_DIR = '1.Training/라벨링데이터/단일경구약제 5000종'
SOURCE_DIR = '1.Training/원천데이터/단일경구약제 5000종'

# 약마다 앞·뒷면 × 조명 3가지로 찍혀 있다 (배경은 대부분 약 하나당 1가지, 일부 약만 3가지).
# 사진을 무작위로 나누면 거의 같은 사진이 학습과 평가에 함께 들어가 점수가 부풀므로, 약마다
# "면 + 조명" 조합 하나를 검증으로, 다른 하나를 평가로 떼어 둔다 (앞면의 둘째 조명 → 평가, 뒷면의 셋째 조명 → 검증).
# 그러면 모든 약이 두 면과 세 조명을 다 학습하면서도, 평가는 "그 약을 못 본 면·조명 조합"으로 하게 된다.


@dataclass(frozen=True)
class Condition:
    side: str  # drug_dir (앞면·뒷면)
    background: str  # back_color
    light: str  # light_color

    @property
    def key(self) -> str:
        return f'{self.side}|{self.background}|{self.light}'


def split_for_kind(conditions: set[str]) -> dict[str, str]:
    """약 하나의 조건 키들 → 'train' | 'val' | 'test'. 값 이름과 상관없이 정렬 순서로 정해 늘 같게 나온다."""
    parsed = [Condition(*key.split('|')) for key in conditions]
    sides = sorted({c.side for c in parsed})
    result = {key: 'train' for key in conditions}
    for i, side in enumerate(sides[:2]):
        lights = sorted({c.light for c in parsed if c.side == side})
        if len(lights) < 2:
            continue
        held = lights[1] if i == 0 else lights[-1]
        for c in parsed:
            if c.side == side and c.light == held:
                result[c.key] = 'test' if i == 0 else 'val'
    return result


def load_index(data_dir: Path) -> dict:
    return json.loads((data_dir / 'index.json').read_text())

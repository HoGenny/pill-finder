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

# 모든 약이 같은 18가지 조건(배경 3 × 조명 3 × 앞·뒷면 2)으로 찍혀 있다.
# 사진을 무작위로 나누면 거의 같은 사진이 학습과 평가에 함께 들어가 점수가 부풀므로,
# 배경·조명 조합 단위로 나눈다. 앞·뒷면마다 9개 조합 중 하나씩을 검증·평가에 떼어 두어
# "학습 때 보지 못한 배경·조명 조합에서도 맞히는가"를 잰다.
VAL_COMBO = 8
TEST_COMBO = 4


@dataclass(frozen=True)
class Condition:
    side: str  # drug_dir (앞면·뒷면)
    background: str  # back_color
    light: str  # light_color

    @property
    def key(self) -> str:
        return f'{self.side}|{self.background}|{self.light}'


def split_conditions(conditions: set[Condition]) -> dict[str, str]:
    """조건 키 → 'train' | 'val' | 'test'. 값의 이름과 상관없이 정렬 순서로 정해 늘 같게 나온다."""
    result: dict[str, str] = {}
    sides = sorted({c.side for c in conditions})
    for side in sides:
        combos = sorted((c for c in conditions if c.side == side), key=lambda c: (c.background, c.light))
        for i, c in enumerate(combos):
            if len(combos) >= 9 and i == TEST_COMBO:
                result[c.key] = 'test'
            elif len(combos) >= 9 and i == VAL_COMBO:
                result[c.key] = 'val'
            else:
                result[c.key] = 'train'
    # 조건이 적은 작은 데이터(가짜 데이터 등)에서도 세 묶음이 다 생기게 한다.
    if 'test' not in result.values() or 'val' not in result.values():
        keys = sorted(result)
        result[keys[0]] = 'test'
        result[keys[-1]] = 'val'
    return result


def load_index(data_dir: Path) -> dict:
    return json.loads((data_dir / 'index.json').read_text())

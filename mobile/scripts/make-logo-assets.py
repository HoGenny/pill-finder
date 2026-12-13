"""알록 대각선 캡슐로 앱 아이콘·시작 화면 이미지를 만든다.

    ml/.venv/bin/python mobile/scripts/make-logo-assets.py    # (Pillow가 있는 파이썬이면 된다)

도형은 src/constants/alrok-mark.ts 의 CAPSULE 과 같다 (바꾸면 둘 다 고친다).
- assets/images/splash-icon.png       시작 화면: 캡슐만 (바탕 투명). app.json imageWidth = CAPSULE_SIZE(150pt)
- assets/images/icon.png              앱 아이콘(안드로이드 옛 방식·웹): 파란 바탕에 캡슐
- assets/images/android-icon-foreground.png / -monochrome.png   안드로이드 적응형 아이콘 (안전 영역 안에)
- assets/images/favicon.png           웹 탭 아이콘
- assets/alrok.icon/Assets/glyph.svg  iOS 아이콘(Icon Composer)의 캡슐 층. 바탕 파랑은 icon.json에 있다.
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

ASSETS = Path(__file__).resolve().parent.parent / 'assets'
BLUE = (0x1B, 0x64, 0xDA, 255)
WHITE = (255, 255, 255, 255)
YELLOW = (0xFF, 0xC8, 0x3D, 255)

# src/constants/alrok-mark.ts 의 CAPSULE: 100×100 상자, 가로 캡슐 x 8~92 · y 30~70, 이음매 x=50, -40도
BOX = 100
ANGLE = -40
TOP, BOTTOM, LEFT, RIGHT, SEAM = 30, 70, 8, 92, 50
R = (BOTTOM - TOP) / 2
LEFT_PATH = 'M50 30 H28 a20 20 0 0 0 0 40 H50 z'
RIGHT_PATH = 'M50 30 H72 a20 20 0 0 1 0 40 H50 z'

SS = 4  # 4배로 그려 줄여서 가장자리를 부드럽게


def half(side: str, n: int = 48) -> list[tuple[float, float]]:
    """가로 캡슐의 한쪽 반을 다각형 점으로 (상자 좌표)."""
    cy = (TOP + BOTTOM) / 2
    if side == 'left':
        cx = LEFT + R
        arc = [(cx - R * math.sin(t), cy - R * math.cos(t)) for t in (i * math.pi / n for i in range(n + 1))]
        return [(SEAM, TOP), *arc, (SEAM, BOTTOM)]
    cx = RIGHT - R
    arc = [(cx + R * math.sin(t), cy - R * math.cos(t)) for t in (i * math.pi / n for i in range(n + 1))]
    return [(SEAM, TOP), *arc, (SEAM, BOTTOM)]


def draw_capsule(size: int, box: float, *, left, right, background=(0, 0, 0, 0), seam: float = 0) -> Image.Image:
    """size×size 이미지 가운데에 한 변 box(px)인 캡슐 상자를 돌려 그린다. seam>0이면 두 반쪽 사이를 그만큼 띄운다."""
    w = size * SS
    image = Image.new('RGBA', (w, w), background)
    d = ImageDraw.Draw(image)
    k = box * SS / BOX
    a = math.radians(ANGLE)  # 화면 좌표(y 아래)에서 음수 = 반시계 = 오른쪽이 위로

    def pt(x: float, y: float) -> tuple[float, float]:
        x, y = x - BOX / 2, y - BOX / 2
        rx = x * math.cos(a) - y * math.sin(a)
        ry = x * math.sin(a) + y * math.cos(a)
        return w / 2 + rx * k, w / 2 + ry * k

    for side, fill in (('left', left), ('right', right)):
        shift = -seam / 2 if side == 'left' else seam / 2
        d.polygon([pt(x + shift, y) for x, y in half(side)], fill=fill)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def glyph_svg() -> str:
    """iOS 아이콘의 캡슐 층 (120×120, 상자를 가운데에 0.86배)."""
    s = 0.86
    t = 60 - BOX * s / 2
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 120 120">\n'
        f'<g transform="translate({t:.2f} {t:.2f}) scale({s}) rotate({ANGLE} 50 50)">\n'
        f'<path d="{LEFT_PATH}" fill="#FFFFFF"/>\n'
        f'<path d="{RIGHT_PATH}" fill="#FFC83D"/>\n'
        '</g>\n</svg>\n'
    )


def main() -> None:
    images = ASSETS / 'images'
    # 시작 화면: 상자가 이미지 전체 (150pt로 그려지므로 1024px이면 넉넉하다)
    draw_capsule(1024, 1024, left=WHITE, right=YELLOW).save(images / 'splash-icon.png')
    # 앱 아이콘: 상자를 아이콘의 72%로
    icon = draw_capsule(1024, 1024 * 0.72, left=WHITE, right=YELLOW, background=BLUE)
    icon.save(images / 'icon.png')
    icon.resize((48, 48), Image.Resampling.LANCZOS).save(images / 'favicon.png')
    # 안드로이드 적응형 아이콘: 가운데 지름 61% 원(안전 영역) 안에 들어가게 상자를 60%로
    draw_capsule(1024, 1024 * 0.6, left=WHITE, right=YELLOW).save(images / 'android-icon-foreground.png')
    # 단색 아이콘은 한 색이라 두 반쪽 사이를 띄워 캡슐로 보이게
    draw_capsule(1024, 1024 * 0.6, left=WHITE, right=WHITE, seam=5).save(images / 'android-icon-monochrome.png')
    (ASSETS / 'alrok.icon' / 'Assets' / 'glyph.svg').write_text(glyph_svg())
    print('만들었어요:', ', '.join(['splash-icon.png', 'icon.png', 'favicon.png', 'android-icon-*.png', 'glyph.svg']))


if __name__ == '__main__':
    main()

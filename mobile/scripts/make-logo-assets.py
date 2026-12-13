"""알록 한글 로고로 앱 아이콘·시작 화면 이미지를 만든다.

    ml/.venv/bin/python mobile/scripts/make-logo-assets.py    # (Pillow가 있는 파이썬이면 된다)

도형은 src/constants/alrok-mark.ts 와 같다 (바꾸면 둘 다 고친다).
- assets/images/splash-icon.png       시작 화면: 옛 모양(속 빈 ㅇ, 점 모음), 흰색. 시작 애니메이션의 첫 모습과 같다.
- assets/images/icon.png              앱 아이콘(안드로이드 옛 방식·웹): 파란 바탕에 흰 글자, ㅇ은 흰 고리
- assets/images/android-icon-foreground.png / -monochrome.png   안드로이드 적응형 아이콘 (안전 영역 안에)
- assets/images/favicon.png           웹 탭 아이콘
- assets/alrok.icon/Assets/glyph.svg  iOS 아이콘(Icon Composer)의 글자 층. 바탕 파랑은 icon.json에 있다.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ASSETS = Path(__file__).resolve().parent.parent / 'assets'
BLUE = (0x1B, 0x64, 0xDA, 255)
WHITE = (255, 255, 255, 255)

# src/constants/alrok-mark.ts 의 MARK
VIEW_X, VIEW_Y, VIEW_W, VIEW_H = 7, 0, 205, 100
STROKE = 10
DOT = (30, 23, 23)
FIXED = [
    [(76, 5), (76, 45)],
    [(12, 65), (88, 65), (88, 80), (12, 80), (12, 95), (90, 95)],
    [(126, 5), (198, 5), (198, 20), (126, 20), (126, 35), (200, 35)],
    [(117, 62), (207, 62)],
    [(128, 80), (196, 80), (196, 95)],
]
A_BAR = [(76, 25), (92, 25)]
O_STEM = [(162, 49), (162, 62)]
OLD_A_DOT = (92, 25)
OLD_O_DOT = (162, 46)
OLD_DOT_STROKE = 14
OLD_RING_STROKE = 8
RING_STROKE = 10  # 파란 바탕에서 지금 모양 ㅇ 고리

SS = 4  # 4배로 그려 줄여서 가장자리를 부드럽게


def draw_mark(size: tuple[int, int], width: float, *, old: bool, ink, background=(0, 0, 0, 0)) -> Image.Image:
    """size 크기 이미지 가운데에 가로 width로 로고를 그린다."""
    w, h = size[0] * SS, size[1] * SS
    image = Image.new('RGBA', (w, h), background)
    d = ImageDraw.Draw(image)
    k = width * SS / VIEW_W
    ox = (w - VIEW_W * k) / 2
    oy = (h - VIEW_H * k) / 2

    def pt(x: float, y: float) -> tuple[float, float]:
        return ox + (x - VIEW_X) * k, oy + (y - VIEW_Y) * k

    def disk(x: float, y: float, r: float, fill) -> None:
        cx, cy = pt(x, y)
        d.ellipse((cx - r * k, cy - r * k, cx + r * k, cy + r * k), fill=fill)

    def polyline(points, stroke: float, fill) -> None:
        # 끝과 꺾임이 둥근 선: 선분 + 꼭짓점마다 원
        for a, b in zip(points, points[1:]):
            d.line([pt(*a), pt(*b)], fill=fill, width=round(stroke * k))
        for p in points:
            disk(*p, stroke / 2, fill)

    # ㅇ: 바깥 지름은 같고, 옛 모양은 가는 테, 지금 모양은 글자 획 굵기의 테 (안으로 바탕 파랑이 보인다)
    cx, cy, r = DOT
    x0, y0 = pt(cx - r, cy - r)
    x1, y1 = pt(cx + r, cy + r)
    d.ellipse((x0, y0, x1, y1), outline=ink, width=round((OLD_RING_STROKE if old else RING_STROKE) * k))
    for line in FIXED:
        polyline(line, STROKE, ink)
    if old:
        disk(*OLD_A_DOT, OLD_DOT_STROKE / 2, ink)
        disk(*OLD_O_DOT, OLD_DOT_STROKE / 2, ink)
    else:
        polyline(A_BAR, STROKE, ink)
        polyline(O_STEM, STROKE, ink)
    return image.resize(size, Image.Resampling.LANCZOS)


def glyph_svg() -> str:
    """iOS 아이콘의 글자 층 (120×120, 가로 80으로 가운데)."""
    s = 80 / VIEW_W
    tx = 60 - 40 - VIEW_X * s
    ty = 60 - VIEW_H * s / 2 - VIEW_Y * s

    def path(points) -> str:
        (x, y), *rest = points
        out = f'M{x} {y}'
        for (px, py), (qx, qy) in zip(points, rest):
            out += f' H{qx}' if qy == py else f' V{qy}'
        return f'<path d="{out}"/>'

    paths = '\n'.join(path(p) for p in [*FIXED, A_BAR, O_STEM])
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 120 120">\n'
        f'<g transform="translate({tx:.3f} {ty:.3f}) scale({s:.5f})">\n'
        f'<circle cx="{DOT[0]}" cy="{DOT[1]}" r="{DOT[2] - RING_STROKE / 2}" fill="none" stroke="#FFFFFF" '
        f'stroke-width="{RING_STROKE}"/>\n'
        f'<g fill="none" stroke="#FFFFFF" stroke-width="{STROKE}" stroke-linecap="round" stroke-linejoin="round">\n'
        f'{paths}\n</g>\n</g>\n</svg>\n'
    )


def main() -> None:
    images = ASSETS / 'images'
    # 시작 화면: 옛 모양, 흰색. app.json의 imageWidth(200pt)로 그려지므로 6배 해상도
    draw_mark((1230, 600), 1230, old=True, ink=WHITE).save(images / 'splash-icon.png')
    # 앱 아이콘: 가로 66%
    icon = draw_mark((1024, 1024), 676, old=False, ink=WHITE, background=BLUE)
    icon.save(images / 'icon.png')
    icon.resize((48, 48), Image.Resampling.LANCZOS).save(images / 'favicon.png')
    # 안드로이드 적응형 아이콘: 가운데 지름 61% 원(안전 영역) 안에 들어가게 가로 53%
    draw_mark((1024, 1024), 540, old=False, ink=WHITE).save(images / 'android-icon-foreground.png')
    draw_mark((1024, 1024), 540, old=False, ink=WHITE).save(images / 'android-icon-monochrome.png')
    (ASSETS / 'alrok.icon' / 'Assets' / 'glyph.svg').write_text(glyph_svg())
    print('만들었어요:', ', '.join(['splash-icon.png', 'icon.png', 'favicon.png', 'android-icon-*.png', 'glyph.svg']))


if __name__ == '__main__':
    main()

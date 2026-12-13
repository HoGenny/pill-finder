"""App Store 스크린샷(6.9인치, 1320×2868)을 만든다.

store/raw/ 의 시뮬레이터 캡처(iPhone 17 Pro Max)에 문구를 얹어 store/screenshots/ 에 저장한다.
실행: ml/.venv/bin/python store/make-screenshots.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).parent
RAW = ROOT / 'raw'
OUT = ROOT / 'screenshots'

W, H = 1320, 2868
BLUE = (27, 100, 218)
YELLOW = (255, 200, 61)
SUB = (214, 229, 255)
FONT = '/System/Library/Fonts/AppleSDGothicNeo.ttc'
EXTRABOLD, MEDIUM = 14, 2

# (원본, 제목, 설명) — 스토어에 보이는 순서
SHOTS = [
    ('1-home.png', '알약 한 알,\n사진으로 찾아요', '모양·색·각인으로도 찾을 수 있어요'),
    ('4-pill.png', '각인·모양·성분을\n한눈에', '식약처 낱알식별 정보로 보여 줘요'),
    ('3-interaction.png', '같이 먹어도\n될까?', '병용금기와 겹치는 성분을 확인해요'),
    ('2-cabinet.png', '먹는 약은\n내 약통에', '약봉투를 찍어 등록하고, 회수 소식도 알려 줘요'),
    ('6-reminder.png', '먹을 시간엔\n알림으로', '안 먹었으면 10분 뒤에 다시 물어봐요'),
    ('5-pharmacy.png', '지금 문 연\n약국 찾기', '심야·휴일 약국도 가까운 순으로'),
]

SHOT_W = 1000  # 화면 폭
SHOT_TOP = 720
RADIUS = 96


def rounded(img: Image.Image, r: int) -> Image.Image:
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, *img.size), r, fill=255)
    out = img.convert('RGBA')
    out.putalpha(mask)
    return out


def compose(src: str, title: str, sub: str) -> Image.Image:
    canvas = Image.new('RGBA', (W, H), BLUE + (255,))
    draw = ImageDraw.Draw(canvas)

    title_font = ImageFont.truetype(FONT, 116, index=EXTRABOLD)
    sub_font = ImageFont.truetype(FONT, 50, index=MEDIUM)
    draw.multiline_text((W / 2, 190), title, font=title_font, fill='white', anchor='ma', align='center', spacing=22)
    draw.text((W / 2, 520), sub, font=sub_font, fill=SUB, anchor='ma')

    shot = Image.open(RAW / src).convert('RGB')
    h = round(shot.height * SHOT_W / shot.width)
    shot = rounded(shot.resize((SHOT_W, h), Image.LANCZOS), RADIUS)

    # 기기 테두리와 그림자
    x = (W - SHOT_W) // 2
    bezel = 18
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        (x - bezel, SHOT_TOP - bezel + 30, x + SHOT_W + bezel, SHOT_TOP + h + bezel + 30),
        RADIUS + bezel,
        fill=(8, 30, 80, 120),
    )
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(40)))
    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle(
        (x - bezel, SHOT_TOP - bezel, x + SHOT_W + bezel, SHOT_TOP + h + bezel), RADIUS + bezel, fill=(17, 24, 39)
    )
    canvas.alpha_composite(shot, (x, SHOT_TOP))

    # 노란 점 하나 — 로고의 ㅇ
    draw.ellipse((W / 2 - 14, 120, W / 2 + 14, 148), fill=YELLOW)
    return canvas.convert('RGB')


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for i, (src, title, sub) in enumerate(SHOTS, 1):
        img = compose(src, title, sub)
        assert img.size == (W, H)
        name = OUT / f'{i:02d}-{Path(src).stem.split("-", 1)[1]}.png'
        img.save(name, optimize=True)
        print(name.relative_to(ROOT.parent))


if __name__ == '__main__':
    main()

"""직접 찍은 알약 사진으로 앱 모델(Core ML)의 실제 정확도를 잰다.

    cd ml && .venv/bin/python -m train.eval_photos runs/pill200_mnv3l_bgswap

사진 두는 법 (ml/data/my_photos/, git에 올라가지 않는다)
    my_photos/
      타이레놀정500밀리그람/      ← 폴더 이름 = 약 이름 일부나 품목기준코드(앱 약 정보 화면 맨 아래)
        1.jpg  2.heic ...
      202005623/
        ...
      _모름/                      ← "_"로 시작하면 정답 없이 "모델이 모르는 약"으로 센다

앱과 똑같이 사진 가운데 정사각형을 224×224로 줄여 Core ML 모델에 넣는다. 앱은 사진을 정사각형으로
잘라 오므로, 사진을 미리 잘라 두면 앱과 가장 같아진다. --zooms 로 가운데를 더 좁게 잘라 보면
"알약을 얼마나 크게 찍어야 잘 맞히는지"도 함께 볼 수 있다 (학습 사진은 알약이 화면 폭의 약 64%).

폴더 이름이 모델이 아는 약(학습한 200종 중 앱 목록에 있는 것)이면 상위 1·5개 정확도에, 앱 목록에는
있지만 모델이 모르는 약이면 "모르는 약"에 들어간다. 모르는 약에서는 앱이 확신(50% 이상)을 보이는지를 잰다.

결과: 화면에 요약, <run>/photo_eval/ 에 사진별 결과(results.csv)와 요약(summary.json).
"""

from __future__ import annotations

import argparse
import csv
import json
import subprocess
import logging
import tempfile
import warnings
from collections import Counter, defaultdict
from pathlib import Path

warnings.filterwarnings('ignore')  # coremltools가 torch 버전 경고를 길게 찍는다 (결과에는 영향 없음)
logging.getLogger('coremltools').setLevel(logging.ERROR)

import coremltools as ct  # noqa: E402
from PIL import Image, ImageOps

from train.common import DATA, ML, ROOT

PILLS = ROOT / 'mobile' / 'src' / 'data' / 'pills.json'
SIZE = 224
CONFIDENT = 0.5  # 앱(result.tsx)이 "확신이 낮아요"를 띄우는 기준
IMAGE_EXT = {'.jpg', '.jpeg', '.png', '.heic', '.heif', '.webp'}


def norm(text: str) -> str:
    return ''.join(text.split()).lower()


def short(name: str) -> str:
    """'타이레놀정500밀리그람(아세트아미노펜)' → '타이레놀정500밀리그람'"""
    return name.split('(')[0] or name


def resolve(folder: str, pills: dict[str, dict], known: set[str]) -> str:
    """폴더 이름을 품목기준코드로 바꾼다. 못 찾거나 여러 개면 이유를 담아 오류를 낸다."""
    if folder in pills:
        return folder
    key = norm(folder)
    exact = [i for i, p in pills.items() if norm(p['name']) == key or norm(short(p['name'])) == key]
    found = exact or [i for i, p in pills.items() if key in norm(p['name'])]
    if len(found) > 1:
        # 모델이 아는 약이 하나뿐이면 그것으로 본다
        in_model = [i for i in found if i in known]
        found = in_model if len(in_model) == 1 else found
    if len(found) == 1:
        return found[0]
    if not found:
        raise SystemExit(f'"{folder}" 폴더: 이 이름의 약을 찾지 못했어요. 앱 약 정보 화면의 품목기준코드로 폴더 이름을 바꿔 주세요.')
    sample = ', '.join(f'{short(pills[i]["name"])}({i})' for i in found[:5])
    raise SystemExit(f'"{folder}" 폴더: 약이 {len(found)}개 걸려요 ({sample} …). 품목기준코드로 폴더 이름을 바꿔 주세요.')


def load(path: Path, tmp: Path) -> Image.Image:
    """사진을 연다. HEIC는 맥의 sips로 JPEG로 바꿔 연다. 회전 정보(EXIF)를 반영한다."""
    if path.suffix.lower() in {'.heic', '.heif'}:
        out = tmp / (path.stem + '.jpg')
        subprocess.run(['sips', '-s', 'format', 'jpeg', str(path), '--out', str(out)], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        path = out
    return ImageOps.exif_transpose(Image.open(path)).convert('RGB')


def model_input(image: Image.Image, zoom: float) -> Image.Image:
    """가운데 정사각형(짧은 변 × zoom)을 224×224로 줄인다. zoom 1.0이 앱의 Vision centerCrop과 같다."""
    side = min(image.size) * zoom
    left, top = (image.width - side) / 2, (image.height - side) / 2
    return image.crop((round(left), round(top), round(left + side), round(top + side))).resize(
        (SIZE, SIZE), Image.BILINEAR)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('run', type=Path, help='학습 결과 폴더 (PillClassifier.mlpackage가 있는 곳)')
    parser.add_argument('--photos', type=Path, default=DATA / 'my_photos')
    parser.add_argument('--zooms', default='1.0,0.75,0.5', help='가운데를 남길 비율들 (1.0 = 앱과 같음)')
    parser.add_argument('--list', action='store_true', help='모델이 아는 약 목록만 보여 주고 끝낸다 (찍을 약 고르기용)')
    args = parser.parse_args()

    run = args.run if args.run.is_absolute() or args.run.exists() else ML / args.run
    package = run / 'PillClassifier.mlpackage'
    if not package.exists():
        raise SystemExit(f'{package} 가 없어요. 먼저 train.export_coreml 을 실행하세요.')
    zooms = [float(z) for z in args.zooms.split(',')]

    pills = {p['id']: p for p in json.loads(PILLS.read_text())}
    mlmodel = ct.models.MLModel(str(package))

    # 라벨(품목기준코드)은 모델 출력의 확률 사전에서 얻는다
    probe = mlmodel.predict({'image': Image.new('RGB', (SIZE, SIZE), 'gray')})
    labels = list(next(v for v in probe.values() if isinstance(v, dict)))
    known = {i for i in labels if i in pills}  # 앱도 목록에 없는 약은 결과에서 뺀다
    if args.list:
        for i in sorted(known, key=lambda i: pills[i]['name']):
            p = pills[i]
            print(f"{i}  {short(p['name'])}  ({p['company']} · {p['shape']} · {p['colorFront']})")
        print(f'\n{len(known)}종. 집에 있는 약을 찾을 땐: ... --list | grep 타이레놀')
        return
    if not args.photos.is_dir():
        raise SystemExit(f'{args.photos} 폴더가 없어요. 약 이름 폴더를 만들고 사진을 넣어 주세요 (이 파일 맨 위 설명 참고).')

    photos: list[tuple[str, str | None, Path]] = []  # (폴더, 정답 품목기준코드 또는 None, 경로)
    for d in sorted(d for d in args.photos.iterdir() if d.is_dir()):
        truth = None if d.name.startswith('_') else resolve(d.name, pills, known)
        for f in sorted(d.iterdir()):
            if f.suffix.lower() in IMAGE_EXT:
                photos.append((d.name, truth, f))
    if not photos:
        raise SystemExit(f'{args.photos} 에 사진이 없어요.')

    out_dir = run / 'photo_eval'
    out_dir.mkdir(exist_ok=True)
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        for folder, truth, path in photos:
            image = load(path, Path(tmp))
            for zoom in zooms:
                out = mlmodel.predict({'image': model_input(image, zoom)})
                probs = next(v for v in out.values() if isinstance(v, dict))
                ranked = [i for i in sorted(probs, key=probs.get, reverse=True) if i in known]
                rank = ranked.index(truth) + 1 if truth in ranked else None
                rows.append({
                    'folder': folder, 'file': path.name, 'zoom': zoom,
                    'truth': truth or '', 'truth_known': truth in known,
                    'top1': ranked[0], 'top1_name': short(pills[ranked[0]]['name']),
                    'top1_score': round(float(probs[ranked[0]]), 4), 'rank': rank or '',
                    'top5': ' '.join(ranked[:5]),
                })

    with open(out_dir / 'results.csv', 'w', newline='', encoding='utf-8-sig') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)

    summary = {'run': run.name, 'photos': len(photos), 'zooms': {}}
    print(f'사진 {len(photos)}장 · 모델 {run.name} · 모델이 아는 약 {len(known)}종\n')
    for zoom in zooms:
        zr = [r for r in rows if r['zoom'] == zoom]
        hit = [r for r in zr if r['truth_known']]
        miss = [r for r in zr if not r['truth_known']]
        s: dict = {}
        if hit:
            n = len(hit)
            s['known'] = {
                'photos': n,
                'top1': sum(r['rank'] == 1 for r in hit) / n,
                'top5': sum(r['rank'] != '' and r['rank'] <= 5 for r in hit) / n,
                # 확신(50% 이상)을 보이면서 틀린 비율 — 가장 위험한 경우
                'confident_wrong': sum(r['rank'] != 1 and r['top1_score'] >= CONFIDENT for r in hit) / n,
                'low_confidence': sum(r['top1_score'] < CONFIDENT for r in hit) / n,
            }
        if miss:
            s['unknown'] = {
                'photos': len(miss),
                'confident': sum(r['top1_score'] >= CONFIDENT for r in miss) / len(miss),
            }
        summary['zooms'][str(zoom)] = s
        label = '앱과 같음' if zoom == 1.0 else f'가운데 {zoom:.0%}'
        line = [f'[{label}]']
        if 'known' in s:
            k = s['known']
            line.append(f'아는 약 {k["photos"]}장: 1순위 {k["top1"]:.0%} · 5순위 안 {k["top5"]:.0%} · '
                        f'확신하며 틀림 {k["confident_wrong"]:.0%} · 확신 낮음 {k["low_confidence"]:.0%}')
        if 'unknown' in s:
            u = s['unknown']
            line.append(f'모르는 약 {u["photos"]}장: 확신을 보임 {u["confident"]:.0%} (낮을수록 좋음)')
        print('  '.join(line))

    # 약별 (앱과 같은 조건)
    base = [r for r in rows if r['zoom'] == zooms[0] and r['truth_known']]
    by_pill: dict[str, list[dict]] = defaultdict(list)
    for r in base:
        by_pill[r['truth']].append(r)
    if by_pill:
        print(f'\n약별 (가운데 {zooms[0]:.0%})')
        per_pill = {}
        for truth, rs in sorted(by_pill.items(), key=lambda kv: sum(r['rank'] == 1 for r in kv[1]) / len(kv[1])):
            top1 = sum(r['rank'] == 1 for r in rs) / len(rs)
            top5 = sum(r['rank'] != '' and r['rank'] <= 5 for r in rs) / len(rs)
            wrong = Counter(r['top1_name'] for r in rs if r['rank'] != 1).most_common(1)
            per_pill[truth] = {'name': short(pills[truth]['name']), 'photos': len(rs), 'top1': top1, 'top5': top5,
                               'often_confused_with': wrong[0][0] if wrong else None}
            note = f' · 주로 {wrong[0][0]}(으)로 봄' if wrong else ''
            print(f'  {short(pills[truth]["name"])}: {len(rs)}장 · 1순위 {top1:.0%} · 5순위 안 {top5:.0%}{note}')
        summary['per_pill'] = per_pill

    (out_dir / 'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=1))
    print(f'\n사진별 결과: {out_dir / "results.csv"}')


if __name__ == '__main__':
    main()

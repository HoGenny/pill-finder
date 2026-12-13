"""AI Hub 라벨과 사진에서 학습용 데이터를 만든다.

사진(976×1280 PNG)에서 라벨의 상자를 중심으로 정사각형을 넉넉히 잘라(알약이 가운데 약 45%) 작게 줄여 저장한다.
학습 때마다 큰 PNG를 풀지 않아도 돼서 빠르고, 앱에서 뷰파인더 안에 알약을 맞춰 찍는 모습과도 비슷하다.

    cd ml && .venv/bin/python -m train.prepare                 # 기본: TS_76·46·38·48 (200종)
    cd ml && .venv/bin/python -m train.prepare --bundles 76 46 --out data/pill100

사진은 zip 그대로(TS_76_단일.zip) 두어도 되고 압축을 풀어 두어도 된다. 이미 만든 사진은 건너뛰므로
중간에 멈춰도 다시 실행하면 이어서 만든다. 잘라 둔 뒤 원본 zip을 지워도 그 사진은 계속 쓴다
(디스크가 모자라 scripts/pick_bundles.py 의 순서대로 나눠 받을 때). 결과: <out>/crops/<약 코드>/*.jpg, <out>/index.json
"""

from __future__ import annotations

import argparse
import io
import json
import time
import zipfile
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image

from train.common import AIHUB_ROOT, DATA, DATASET_DIR, LABEL_DIR, SOURCE_DIR, Condition, split_for_kind

DEFAULT_BUNDLES = [76, 46, 38, 48]


def read_labels(label_zip: Path) -> list[dict]:
    """라벨 zip에서 사진 한 장당 필요한 값만 뽑는다."""
    rows = []
    with zipfile.ZipFile(label_zip) as z:
        for name in z.namelist():
            if not name.endswith('.json'):
                continue
            data = json.loads(z.read(name))
            image = data['images'][0]
            if not data.get('annotations'):
                continue
            rows.append({
                'file': image['file_name'],
                'code': image['dl_mapping_code'],
                'item_seq': str(image.get('item_seq') or ''),
                'name': image.get('dl_name') or '',
                'bbox': data['annotations'][0]['bbox'],
                'image_size': (image.get('width') or 976, image.get('height') or 1280),
                'condition': Condition(image['drug_dir'], image['back_color'], image['light_color']).key,
            })
    return rows


class Sources:
    """사진 파일 이름 → 있는 곳 (zip 안 또는 폴더). 고른 묶음만 찾는다."""

    def __init__(self, source_dir: Path, bundles: list[int]):
        self.where: dict[str, tuple[str, str]] = {}
        for n in bundles:
            zip_path = source_dir / f'TS_{n}_단일.zip'
            if zip_path.exists():
                with zipfile.ZipFile(zip_path) as z:
                    for member in z.namelist():
                        if member.endswith('.png'):
                            self.where[Path(member).name] = (str(zip_path), member)
        if source_dir.is_dir():
            for path in source_dir.rglob('*.png'):
                self.where.setdefault(path.name, ('', str(path)))

    def get(self, file_name: str):
        return self.where.get(file_name)


_zips: dict[str, zipfile.ZipFile] = {}


def _open(location: tuple[str, str]) -> Image.Image:
    zip_path, member = location
    if zip_path:
        z = _zips.get(zip_path) or _zips.setdefault(zip_path, zipfile.ZipFile(zip_path))
        return Image.open(io.BytesIO(z.read(member)))
    return Image.open(member)


def crop_window(bbox: list, width: int, height: int, margin: float) -> tuple[int, int, int]:
    """알약 상자를 가운데 두는 정사각형 (left, top, side). 사진 밖으로 나가면 안쪽으로 민다."""
    x, y, w, h = bbox
    side = min(max(w, h) * margin, width, height)
    left = min(max(x + w / 2 - side / 2, 0), width - side)
    top = min(max(y + h / 2 - side / 2, 0), height - side)
    return round(left), round(top), round(side)


def box_in_crop(bbox: list, window: tuple[int, int, int], size: int) -> list[float]:
    """자른 사진(size px) 안에서 알약 상자 [x0, y0, x1, y1]. 배경 바꾸기에서 알약 자리를 정하는 데 쓴다."""
    x, y, w, h = bbox
    left, top, side = window
    k = size / side
    return [round((x - left) * k, 1), round((y - top) * k, 1), round((x + w - left) * k, 1), round((y + h - top) * k, 1)]


def crop_one(job: tuple) -> bool:
    location, bbox, out_path, size, margin = job
    out = Path(out_path)
    if out.exists():
        return True
    try:
        image = _open(location).convert('RGB')
    except Exception:
        return False
    left, top, side = crop_window(bbox, image.width, image.height, margin)
    crop = image.crop((left, top, left + side, top + side))
    crop = crop.resize((size, size), Image.Resampling.BICUBIC)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix('.tmp')
    crop.save(tmp, 'JPEG', quality=92)
    tmp.rename(out)
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--bundles', type=int, nargs='+', default=DEFAULT_BUNDLES, help='사진 묶음 번호 (TS_n)')
    parser.add_argument('--aihub-root', type=Path, default=AIHUB_ROOT)
    parser.add_argument('--out', type=Path, default=DATA / 'pill200')
    parser.add_argument('--size', type=int, default=320, help='저장할 정사각형 크기(px)')
    parser.add_argument('--margin', type=float, default=2.2, help='알약 상자의 몇 배로 자를지')
    parser.add_argument('--workers', type=int, default=8)
    args = parser.parse_args()

    base = args.aihub_root / DATASET_DIR
    rows: list[dict] = []
    for n in args.bundles:
        label_zip = base / LABEL_DIR / f'TL_{n}_단일.zip'
        if not label_zip.exists():
            raise SystemExit(f'라벨이 없습니다: {label_zip}')
        rows += read_labels(label_zip)
    print(f'라벨 {len(rows):,}장, 약 {len({r["code"] for r in rows})}종')

    sources = Sources(base / SOURCE_DIR, args.bundles)

    def crop_path(r: dict) -> str:
        return f'crops/{r["code"]}/{Path(r["file"]).stem}.jpg'

    # 원본 zip을 지운 묶음도, 이미 잘라 둔 사진이 있으면 그대로 쓴다 (디스크가 모자라 나눠 받을 때)
    found = [r for r in rows if sources.get(r['file']) or (args.out / crop_path(r)).exists()]
    print(f'사진을 찾은 것 {len(found):,}장 / {len(rows):,}장')
    if not found:
        raise SystemExit(f'사진이 없습니다. {base / SOURCE_DIR} 에 TS_n_단일.zip 또는 압축 푼 폴더를 두세요.')

    codes = sorted({r['code'] for r in found})
    label_of = {c: i for i, c in enumerate(codes)}
    info = {r['code']: r for r in found}
    conditions_of: dict[str, set[str]] = {}
    for r in found:
        conditions_of.setdefault(r['code'], set()).add(r['condition'])
    split_of = {code: split_for_kind(conds) for code, conds in conditions_of.items()}

    jobs, samples = [], []
    for r in found:
        rel = crop_path(r)
        jobs.append((sources.get(r['file']), r['bbox'], str(args.out / rel), args.size, args.margin))
        window = crop_window(r['bbox'], *r['image_size'], args.margin)
        samples.append({'path': rel, 'label': label_of[r['code']], 'condition': r['condition'],
                        'split': split_of[r['code']][r['condition']], 'box': box_in_crop(r['bbox'], window, args.size)})

    start, ok = time.time(), 0
    with ProcessPoolExecutor(args.workers) as pool:
        for i, done in enumerate(pool.map(crop_one, jobs, chunksize=64), 1):
            ok += done
            if i % 2000 == 0 or i == len(jobs):
                rate = i / (time.time() - start)
                print(f'  {i:,}/{len(jobs):,}장 ({rate:.0f}장/초, 남은 시간 {(len(jobs) - i) / rate / 60:.0f}분)')
    failed = {s['path'] for s, j in zip(samples, jobs) if not Path(j[2]).exists()}
    samples = [s for s in samples if s['path'] not in failed]

    counts = Counter(s['label'] for s in samples)
    classes = [{'code': c, 'item_seq': info[c]['item_seq'], 'name': info[c]['name'], 'images': counts[i]}
               for i, c in enumerate(codes)]
    index = {'bundles': args.bundles, 'size': args.size, 'margin': args.margin, 'classes': classes,
             'samples': samples}
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / 'index.json').write_text(json.dumps(index, ensure_ascii=False))

    per_split = Counter(s['split'] for s in samples)
    print(f'완료: {len(classes)}종, 학습 {per_split["train"]:,} · 검증 {per_split["val"]:,} · 평가 {per_split["test"]:,}장'
          f' (실패 {len(failed)}장) → {args.out}')


if __name__ == '__main__':
    main()

"""scripts/pick_bundles.py 가 고른 AI Hub 사진 묶음을 차수별로 받고 → 자르고 → 원본 zip을 지운다.

    cd ml
    .venv/bin/python scripts/fetch_aihub.py --dry-run     # 무엇을 할지만 보여 준다 (받지 않음)
    .venv/bin/python scripts/fetch_aihub.py               # 실행. 멈춰도 다시 실행하면 이어서 한다
    .venv/bin/python scripts/fetch_aihub.py --keep-zips   # 자른 뒤 zip을 지우지 않는다

준비 (한 번)
- AI Hub API 키를 ml/.env 에 AIHUB_API_KEY=... 로 넣는다. 키는 화면·로그·명령줄에 남기지 않는다.

aihubshell 을 쓰지 않는 까닭: aihubshell 도 이 API(https://api.aihub.or.kr/down/0.6/<datasetkey>.do)를 부르는 셸
스크립트인데, macOS 기본 bash(3.2)에서는 조각을 합칠 때 한글 파일 이름(TS_21_단일.zip)을 printf %q 가 $'\353…'로
바꿔 조각을 못 찾고 빈 zip을 만든 뒤 조각은 지워 버린다. 그래서 같은 API를 직접 불러, 받는 tar를 바로 풀고
조각을 순서대로 이어 붙이며 지운다 (디스크는 묶음 크기의 약 1배만 쓴다).
- python3 ml/scripts/pick_bundles.py 를 먼저 실행해 ml/data/next_bundles.json 을 만든다.

차수마다
1. 남은 디스크가 받을 크기의 1.3배보다 적으면 멈춘다.
2. 그 차수의 묶음을 하나씩 받아 원래 폴더(원천데이터/단일경구약제 5000종)에 zip으로 만든다 (이미 받은 zip은 건너뛴다).
3. train.prepare 로 지금까지 받은 모든 묶음을 data/pill1000 에 자른다 (이미 자른 사진은 건너뛴다).
4. 묶음마다 잘린 사진 수가 라벨 수와 같으면 원본 zip을 지우고 완료로 적는다 (ml/data/fetch_state.json).
   지금 쓰는 200종 모델의 원본(이 스크립트가 받지 않은 zip)은 지우지 않는다.

데이터는 이 맥(국내)에만 받는다 (AI Hub 이용 조건: 국외 반출 금지).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ML = ROOT / 'ml'
DATA = ML / 'data'
AIHUB = DATA / 'aihub'
SOURCE_DIR = AIHUB / '166.약품식별 인공지능 개발을 위한 경구약제 이미지 데이터' / '01.데이터' / '1.Training' / '원천데이터' / '단일경구약제 5000종'
PLAN = DATA / 'next_bundles.json'
STATE = DATA / 'fetch_state.json'
DATASET_KEY = '576'  # AI Hub 경구약제 이미지 데이터 (dataSetSn=576)
DOWNLOAD_URL = f'https://api.aihub.or.kr/down/0.6/{DATASET_KEY}.do'  # aihubshell 0.6 과 같은 주소
WORK = AIHUB / '_download'  # 받는 중인 조각을 두는 곳
OUT = 'data/pill1000'


def api_key() -> str:
    key = os.environ.get('AIHUB_API_KEY', '')
    env = ML / '.env'
    if not key and env.exists():
        for line in env.read_text().splitlines():
            if line.startswith('AIHUB_API_KEY='):
                key = line.split('=', 1)[1].strip().strip('"\'')
    return key


def download(filekey: int, name: str, dest: Path, key: str) -> None:
    """AI Hub 파일 하나를 받아 dest 에 만든다. 받는 tar를 바로 풀고(저장하지 않음), 조각(<name>.part<시작 바이트>)을
    시작 바이트 순으로 이어 붙이며 지운다. 조각이 빠졌거나 순서가 어긋나면 오류를 낸다."""
    if WORK.exists():
        shutil.rmtree(WORK)  # 지난번에 끊긴 조각
    WORK.mkdir(parents=True)
    # 키는 명령줄 인자가 아니라 표준 입력(curl 설정)으로 넘겨 ps 등에 보이지 않게 한다
    config = f'url = "{DOWNLOAD_URL}?fileSn={filekey}"\nheader = "apikey:{key}"\n'
    curl = subprocess.Popen(['curl', '-L', '--fail', '--progress-bar', '-K', '-'], stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE)
    tar = subprocess.Popen(['tar', '-xf', '-', '-C', str(WORK)], stdin=curl.stdout)
    curl.stdout.close()
    curl.stdin.write(config.encode())
    curl.stdin.close()
    tar_code, curl_code = tar.wait(), curl.wait()
    if curl_code != 0:
        raise SystemExit(f'{name}: 받기 실패 (curl 종료 코드 {curl_code}; 22면 키나 사용 승인 문제일 수 있어요).')
    if tar_code != 0:
        raise SystemExit(f'{name}: 받은 내용을 풀지 못했어요 (tar 종료 코드 {tar_code}).')

    merge_parts(WORK, name, dest)
    shutil.rmtree(WORK)


def merge_parts(work: Path, name: str, dest: Path) -> None:
    """work 아래 <name>.part<시작 바이트> 조각들을 시작 바이트 순으로 dest 에 이어 붙이고 조각은 지운다."""
    # 이름은 한글이 NFC/NFD 어느 쪽이든 맞도록 앞의 'TS_21_' 부분만 본다
    stem = name.split('_')[0] + '_' + name.split('_')[1] + '_'  # 'TS_21_'
    parts = []
    for path in work.rglob('*'):
        m = re.search(r'\.zip\.part(\d+)$', path.name)
        if path.is_file() and path.name.startswith(stem) and m:
            parts.append((int(m.group(1)), path))
    if not parts:
        raise SystemExit(f'{name}: 받은 조각이 없어요 ({work}).')
    parts.sort()
    offset = 0
    for start, path in parts:  # 지우기 전에 빠진 조각이 없는지 먼저 본다
        if start != offset:
            raise SystemExit(f'{name}: 조각이 빠졌어요 ({offset}바이트 자리에 {start}바이트 조각). 조각은 그대로 두었어요.')
        offset += path.stat().st_size
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix('.zip.merging')
    with open(tmp, 'wb') as out:
        for start, path in parts:
            with open(path, 'rb') as f:
                shutil.copyfileobj(f, out, 16 * 1024 * 1024)
            path.unlink()
    tmp.rename(dest)


def zip_path(bundle: str) -> Path:
    return SOURCE_DIR / f'{bundle}_단일.zip'


def zip_ok(path: Path) -> bool:
    try:
        with zipfile.ZipFile(path) as z:
            return any(n.endswith('.png') for n in z.namelist())
    except (OSError, zipfile.BadZipFile):
        return False


def cropped(bundle: str, inventory: dict) -> tuple[int, int]:
    """(잘린 사진 수, 라벨 수) — 이 묶음에 든 약들 기준."""
    codes = [c for c, d in inventory['drugs'].items() if bundle in d['bundles']]
    done = sum(len(list((ML / OUT / 'crops' / c).glob('*.jpg'))) for c in codes)
    want = next(b['images'] for b in inventory['bundles'] if b['source'] == bundle)
    return done, want


def batches(bundles: list[str], sizes: dict[str, float], limit: float) -> list[list[str]]:
    out, size = [[]], 0.0
    for b in bundles:
        if out[-1] and size + sizes[b] > limit:
            out.append([])
            size = 0.0
        out[-1].append(b)
        size += sizes[b]
    return [o for o in out if o]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--dry-run', action='store_true', help='받지 않고 할 일만 보여 준다')
    parser.add_argument('--keep-zips', action='store_true', help='자른 뒤에도 원본 zip을 남긴다')
    parser.add_argument('--batch-gb', type=float, default=100, help='한 번에 받을 크기 (GB)')
    args = parser.parse_args()

    if not PLAN.exists():
        raise SystemExit('ml/data/next_bundles.json 이 없어요. 먼저: python3 ml/scripts/pick_bundles.py')
    plan = json.loads(PLAN.read_text())
    inventory = json.loads((DATA / 'aihub_inventory.json').read_text())
    info = plan['bundles']
    state = json.loads(STATE.read_text()) if STATE.exists() else {'done': []}

    if any(not b.startswith('TS_') for b in plan['picked']):
        raise SystemExit('검증 묶음(VS)은 아직 train.prepare가 읽지 못해요. pick_bundles.py 를 --with-val 없이 다시 실행하세요.')
    todo = [b for b in plan['picked'] if b not in state['done']]
    all_numbers = [b.split('_')[1] for b in plan['owned'] + plan['picked']]
    groups = batches(todo, {b: info[b]['gb'] for b in todo}, args.batch_gb)

    print(f"계획: 새 묶음 {len(plan['picked'])}개 중 완료 {len(state['done'])}개, 남은 {len(todo)}개 "
          f"({sum(info[b]['gb'] for b in todo):.0f}GB, {len(groups)}차)")
    for i, g in enumerate(groups, 1):
        have = [b for b in g if zip_ok(zip_path(b))]
        print(f"  {i}차 {sum(info[b]['gb'] for b in g):4.0f}GB  {', '.join(g)}"
              + (f"  (이미 받음: {', '.join(have)})" if have else ''))
    if not todo:
        print('모두 끝났어요. 학습: cd ml && .venv/bin/python -m train.train --data data/pill1000')
        return

    key = api_key()
    if not key:
        message = 'AI Hub API 키가 없어요. ml/.env 에 AIHUB_API_KEY=... 를 넣어 주세요.'
        if not args.dry_run:
            raise SystemExit(message)
        print(f'준비 필요: {message}')
    if args.dry_run:
        print('\n--dry-run 이라 여기서 멈춰요.')
        return

    for i, group in enumerate(groups, 1):
        size = sum(info[b]['gb'] for b in group)
        need = [b for b in group if not zip_ok(zip_path(b))]
        free = shutil.disk_usage(ML).free / 1e9
        if need and free < sum(info[b]['gb'] for b in need) * 1.3:
            raise SystemExit(f'{i}차({size:.0f}GB)를 받기에 디스크가 모자라요 (남은 {free:.0f}GB). '
                             f'공간을 비우거나 --batch-gb 를 줄여 다시 실행하세요.')

        for n, b in enumerate(need, 1):
            print(f'\n[{i}차 {n}/{len(need)}] {b} 받는 중 ({info[b]["gb"]:.0f}GB)', flush=True)
            zip_path(b).unlink(missing_ok=True)  # 지난번에 남은 빈 zip
            download(info[b]['filekey'], zip_path(b).name, zip_path(b), key)
            if not zip_ok(zip_path(b)):
                raise SystemExit(f'{b}: 합친 zip이 열리지 않아요. 지우고 다시 실행하면 새로 받아요.')
            print(f'  {b}: zip 완성 ({zip_path(b).stat().st_size / 1e9:.1f}GB)', flush=True)

        print(f'[{i}차] 자르는 중', flush=True)
        subprocess.run([sys.executable, '-m', 'train.prepare', '--bundles', *all_numbers, '--out', OUT],
                       cwd=ML, check=True)

        for b in group:
            done, want = cropped(b, inventory)
            if done < want:
                raise SystemExit(f'{b}: 잘린 사진이 {done}/{want}장뿐이에요. zip은 그대로 두었어요.')
            if not args.keep_zips:
                zip_path(b).unlink(missing_ok=True)
            state['done'].append(b)
            STATE.write_text(json.dumps(state, indent=1))
            print(f'  {b}: {done}장 자름' + ('' if args.keep_zips else ' · zip 지움'))

    print('\n모두 끝났어요. 학습: cd ml && .venv/bin/python -m train.train --data data/pill1000')


if __name__ == '__main__':
    main()

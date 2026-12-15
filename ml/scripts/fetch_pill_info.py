"""식약처 「의약품 낱알식별 정보」 API에서 약 목록을 모두 받아 앱 데이터로 저장한다.

준비:
    공공데이터포털(https://www.data.go.kr/data/15057639/openapi.do)에서 활용신청을 하고
    받은 인증키를 ml/.env 파일에 다음처럼 적는다. (채팅이나 커밋에 올리지 않는다)

        DATA_GO_KR_SERVICE_KEY=발급받은_키

실행 (저장소 맨 위 폴더에서):
    python3 ml/scripts/fetch_pill_info.py

결과:
    ml/data/pill_info_raw.json     API 원본 응답 (학습 데이터의 라벨과 연결할 때 쓴다)
    mobile/src/data/pills.json     앱이 읽는 약 목록 (예시 데이터를 덮어쓴다)

표준 라이브러리만 쓰므로 따로 설치할 것이 없다.
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = ROOT / "ml" / ".env"
RAW_OUT = ROOT / "ml" / "data" / "pill_info_raw.json"
APP_OUT = ROOT / "mobile" / "src" / "data" / "pills.json"

ENDPOINT = "https://apis.data.go.kr/1471000/MdcinGrnIdntfcInfoService03/getMdcinGrnIdntfcInfoList03"
PAGE_SIZE = 100
RETRIES = 5
# 서버가 응답 없이 연결을 끊거나(RemoteDisconnected) 받는 중에 끊기면(IncompleteRead) URLError로 오지 않는다.
NETWORK_ERRORS = (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException)


def load_service_key() -> str:
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "").strip()
    if not key and ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "DATA_GO_KR_SERVICE_KEY":
                key = value.strip().strip('"').strip("'")
    if not key:
        sys.exit(
            "인증키가 없습니다. ml/.env 파일에 DATA_GO_KR_SERVICE_KEY=발급받은_키 를 적어 주세요.\n"
            "(공공데이터포털 > 의약품 낱알식별 정보 > 활용신청)"
        )
    # 포털은 '인코딩 키'와 '디코딩 키'를 둘 다 보여 준다. 어느 쪽을 넣어도 되도록 한 번 풀어 둔다.
    return urllib.parse.unquote(key)


def fetch_page(key: str, page: int, retries: int = RETRIES) -> dict:
    query = urllib.parse.urlencode({"serviceKey": key, "pageNo": page, "numOfRows": PAGE_SIZE, "type": "json"})
    return fetch_page_url(f"{ENDPOINT}?{query}", retries)


def fetch_page_url(url: str, retries: int = RETRIES) -> dict:
    """요청 주소 하나를 받아 JSON으로 돌려준다. 네트워크 오류는 잠시 쉬었다 다시 시도한다."""
    for attempt in range(1, retries + 1):
        try:
            with urllib.request.urlopen(url, timeout=30) as resp:
                text = resp.read().decode("utf-8")
            try:
                return json.loads(text)
            except json.JSONDecodeError:
                # 인증 오류는 JSON이 아니라 XML로 온다.
                raise RuntimeError(f"API가 JSON이 아닌 응답을 보냈습니다 (인증키 확인 필요):\n{text[:500]}")
        except NETWORK_ERRORS as err:
            if attempt == retries:
                raise
            wait = 2**attempt  # 2, 4, 8, 16초
            print(f"  요청 실패({err}), {wait}초 뒤 다시 시도", file=sys.stderr)
            time.sleep(wait)
    raise AssertionError("unreachable")


def extract_items(payload: dict) -> tuple[list[dict], int]:
    body = payload.get("body") or payload.get("response", {}).get("body") or {}
    items = body.get("items") or []
    if isinstance(items, dict):  # {"item": [...]} 또는 {"item": {...}} 형태도 처리
        items = items.get("item") or []
        if isinstance(items, dict):
            items = [items]
    return list(items), int(body.get("totalCount") or 0)


def to_app_pill(item: dict) -> dict:
    """API 항목 하나를 앱의 Pill 형태(mobile/src/lib/types.ts)로 바꾼다."""

    def s(name: str) -> str:
        value = item.get(name)
        return "" if value is None else str(value).strip()

    pill = {
        "id": s("ITEM_SEQ"),
        "name": s("ITEM_NAME"),
        "company": s("ENTP_NAME"),
        "imprintFront": s("PRINT_FRONT"),
        "imprintBack": s("PRINT_BACK"),
        "shape": s("DRUG_SHAPE"),
        "colorFront": s("COLOR_CLASS1"),
        "colorBack": s("COLOR_CLASS2"),
        "appearance": s("CHART"),
        "className": s("CLASS_NAME"),
        "otc": s("ETC_OTC_NAME"),
    }
    if s("ITEM_IMAGE"):
        pill["imageUrl"] = s("ITEM_IMAGE")
    return pill


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from-raw", type=Path, help="API를 부르지 않고 이미 받아 둔 원본 JSON으로 앱 데이터만 다시 만든다")
    parser.add_argument("--max-pages", type=int, default=0, help="시험 삼아 앞쪽 몇 쪽만 받기 (0이면 전부)")
    args = parser.parse_args()

    if args.from_raw:
        items = json.loads(args.from_raw.read_text(encoding="utf-8"))
    else:
        key = load_service_key()
        first, total = extract_items(fetch_page(key, 1))
        pages = -(-total // PAGE_SIZE) if total else 1
        if args.max_pages:
            pages = min(pages, args.max_pages)
        print(f"전체 {total}개, {pages}쪽을 받습니다.")
        items = first
        for page in range(2, pages + 1):
            page_items, _ = extract_items(fetch_page(key, page))
            items.extend(page_items)
            if page % 20 == 0:
                print(f"  {page}/{pages}쪽, 지금까지 {len(items)}개")
            time.sleep(0.1)
        RAW_OUT.parent.mkdir(parents=True, exist_ok=True)
        RAW_OUT.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"원본 저장: {RAW_OUT.relative_to(ROOT)} ({len(items)}개)")

    seen: set[str] = set()
    pills = []
    for item in items:
        pill = to_app_pill(item)
        if pill["id"] and pill["name"] and pill["id"] not in seen:
            seen.add(pill["id"])
            pills.append(pill)
    pills.sort(key=lambda p: p["name"])

    APP_OUT.write_text(json.dumps(pills, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size_mb = APP_OUT.stat().st_size / 1_000_000
    print(f"앱 데이터 저장: {APP_OUT.relative_to(ROOT)} ({len(pills)}개, {size_mb:.1f}MB)")


if __name__ == "__main__":
    main()

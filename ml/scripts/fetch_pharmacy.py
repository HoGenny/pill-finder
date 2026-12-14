"""전국 약국 위치와 요일별 영업시간을 받아 앱의 "지금 문 연 약국" 데이터로 만든다.

앱이 API를 직접 부르지 않고 이 데이터를 앱 안에 넣어 쓴다. 인증키를 앱에 넣지 않아도 되고,
인터넷이 느려도 바로 보여 줄 수 있다. 영업시간이 바뀌면 이 스크립트를 다시 돌려 앱을 갱신한다.

준비:
    공공데이터포털에서 아래 두 API를 활용신청한다. 인증키는 낱알식별 정보와 같은 ml/.env 키를 쓴다.
      - 국립중앙의료원_전국 약국 정보 조회 서비스 (data.go.kr/data/15000576)
      - 한국천문연구원_특일 정보 (data.go.kr/data/15012690)   공휴일에는 공휴일 영업시간으로 보여 주기 위해

실행 (저장소 맨 위 폴더에서):
    python3 ml/scripts/fetch_pharmacy.py              # 받기 + 앱 데이터 만들기 (약 1분)
    python3 ml/scripts/fetch_pharmacy.py --from-raw   # 받아 둔 원본으로 앱 데이터만 다시 만들기

결과:
    ml/data/pharmacy_raw.json           API 원본 (약국)
    ml/data/holidays_raw.json           API 원본 (올해·내년 공휴일)
    mobile/src/data/pharmacies.json     앱이 읽는 약국 데이터
"""

from __future__ import annotations

import argparse
import datetime as dt
import importlib.util
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

_spec = importlib.util.spec_from_file_location("fetch_pill_info", Path(__file__).with_name("fetch_pill_info.py"))
pill_info = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pill_info)

ROOT = pill_info.ROOT
RAW = ROOT / "ml" / "data" / "pharmacy_raw.json"
HOLIDAYS_RAW = ROOT / "ml" / "data" / "holidays_raw.json"
APP_OUT = ROOT / "mobile" / "src" / "data" / "pharmacies.json"

URL = "https://apis.data.go.kr/B552657/ErmctInsttInfoInqireService/getParmacyListInfoInqire"
HOLIDAY_URL = "https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo"
PAGE_SIZE = 1000
FIELDS = ["dutyName", "dutyAddr", "dutyTel1", "wgs84Lat", "wgs84Lon"] + [
    f"dutyTime{d}{se}" for d in range(1, 9) for se in "sc"
]


def checked(xml_text: str) -> ET.Element:
    """XML 응답을 읽는다. 인증 오류 같은 응답이면 RuntimeError."""
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as err:
        raise RuntimeError(f"API 응답을 읽지 못했습니다: {xml_text[:300]}") from err
    code = root.findtext("header/resultCode")
    if code is None or code.strip() not in ("00", "0000"):
        message = root.findtext(".//errMsg") or root.findtext("header/resultMsg") or xml_text[:300]
        raise RuntimeError(f"API 오류 (인증키·활용신청 확인 필요): {message.strip()}")
    return root


def parse_page(xml_text: str) -> tuple[list[dict], int]:
    """XML 응답 한 쪽 → (약국 목록, 전체 개수)."""
    root = checked(xml_text)
    items = [{f: (item.findtext(f) or "").strip() for f in FIELDS} for item in root.iter("item")]
    return items, int(root.findtext("body/totalCount") or 0)


def get(url: str, params: dict) -> str:
    query = urllib.parse.urlencode(params)
    for attempt in range(1, 4):
        try:
            with urllib.request.urlopen(f"{url}?{query}", timeout=60) as resp:
                return resp.read().decode("utf-8")
        except (urllib.error.URLError, TimeoutError) as err:
            if attempt == 3:
                raise
            print(f"  요청 실패({err}), {attempt * 2}초 뒤 다시 시도", file=sys.stderr)
            time.sleep(attempt * 2)
    raise AssertionError("unreachable")


def fetch_page(key: str, page: int) -> tuple[list[dict], int]:
    return parse_page(get(URL, {"serviceKey": key, "pageNo": page, "numOfRows": PAGE_SIZE}))


def parse_holidays(xml_text: str) -> list[str]:
    """특일 정보 한 달 → 쉬는 날 ["2026-12-25", ...]"""
    days = []
    for item in checked(xml_text).iter("item"):
        day = (item.findtext("locdate") or "").strip()
        if (item.findtext("isHoliday") or "").strip() == "Y" and len(day) == 8:
            days.append(f"{day[:4]}-{day[4:6]}-{day[6:]}")
    return days


def download_holidays(key: str) -> list[str]:
    """올해와 내년 공휴일(대체공휴일 포함). 특일 정보 API를 못 쓰면 빈 목록과 경고."""
    year = dt.date.today().year
    days: list[str] = []
    try:
        for y in (year, year + 1):
            for m in range(1, 13):
                params = {"serviceKey": key, "solYear": y, "solMonth": f"{m:02d}", "numOfRows": 50}
                days.extend(parse_holidays(get(HOLIDAY_URL, params)))
                time.sleep(0.1)
    except RuntimeError as err:
        print(f"경고: 공휴일을 받지 못해 공휴일 영업시간을 쓰지 않습니다. {err}", file=sys.stderr)
        return []
    days = sorted(set(days))
    HOLIDAYS_RAW.write_text(json.dumps(days, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"공휴일 {len(days)}일 ({year}~{year + 1})")
    return days


def download() -> list[dict]:
    key = pill_info.load_service_key()
    items, total = fetch_page(key, 1)
    pages = -(-total // PAGE_SIZE) if total else 1
    print(f"약국 {total}곳, {pages}쪽")
    for n in range(2, pages + 1):
        items.extend(fetch_page(key, n)[0])
        print(f"  {n}/{pages}쪽, 지금까지 {len(items)}곳")
        time.sleep(0.2)
    RAW.parent.mkdir(parents=True, exist_ok=True)
    RAW.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"원본 저장: {RAW.relative_to(ROOT)} ({len(items)}곳)")
    download_holidays(key)
    return items


def hhmm(text: str) -> str | None:
    """"0900" → "0900". 비었거나 이상한 값은 None. 자정 넘김은 "2500"처럼 24 이상으로 온다."""
    text = text.strip()
    if len(text) == 3:
        text = "0" + text
    if len(text) != 4 or not text.isdigit() or int(text[2:]) >= 60 or int(text[:2]) > 36:
        return None
    return text


def hours(item: dict) -> str:
    """요일별 영업시간 8칸(월~일, 공휴일)을 쉼표로 잇는다. 한 칸은 "09001900", 쉬는 날은 빈칸."""
    days = []
    for d in range(1, 9):
        start, close = hhmm(item.get(f"dutyTime{d}s", "")), hhmm(item.get(f"dutyTime{d}c", ""))
        days.append(f"{start}{close}" if start and close and start != close else "")
    return ",".join(days)


# 한약국(한약사가 여는 약국)은 뺀다. API에 약국 종류가 없어 이름으로 가린다.
# "행복한약국", "대한약국"처럼 '…한 약국'으로 읽히는 이름이 훨씬 많으므로, 확실한 경우만 뺀다.
HERBAL_WORDS = ("경희", "원광", "동의", "보감", "허준", "본초", "인삼", "약초", "신농", "약손", "한림", "옻", "자연", "들뫼풀")
NOT_HERBAL = ("시원",)  # "시원한 약국"


def is_herbal(name: str) -> bool:
    """한약국으로 보이는 이름인지. 애매하면 일반 약국으로 둔다."""
    name = " ".join(name.split())
    if re.search(r"한약방|한방|한약약국", name):  # "경희한방한약국", "분당경희한약약국"
        return True
    if re.search(r"(^|\s)한약국", name):  # "한약국", "정담 한약국"
        return True
    m = re.search(r"([가-힣A-Za-z0-9]+)한약국", name)
    if not m or m.group(1) in NOT_HERBAL:
        return False
    word = m.group(1)
    if word.endswith("한"):  # "청호한한약국"
        return True
    if len(word) >= 2 and word[-1] in "당원":  # "동인당한약국", "혜민원한약국"
        return True
    return any(w in word for w in HERBAL_WORDS)  # "경희행복한약국", "동의보감한약국"


def to_app_row(item: dict) -> list | None:
    """[이름, 주소, 전화, 위도×1e5, 경도×1e5, 영업시간]. 좌표가 없거나 국내가 아니면 None."""
    try:
        lat, lon = float(item["wgs84Lat"]), float(item["wgs84Lon"])
    except (KeyError, ValueError):
        return None
    if not (33 <= lat <= 39 and 124 <= lon <= 132):
        return None
    name, address, tel = (" ".join(item.get(k, "").split()) for k in ("dutyName", "dutyAddr", "dutyTel1"))
    return [name, address, clean_tel(tel), round(lat * 1e5), round(lon * 1e5), hours(item)]


def clean_tel(tel: str) -> str:
    """걸 수 있는 첫 번호만 남긴다. "031-8015-5105,7" → "031-8015-5105", "031)5173-0405" → "031-5173-0405".
    "031-000-0000"처럼 자리만 채운 번호나 너무 짧은 값은 빈칸으로.
    앱(mobile/src/lib/pharmacies.ts의 cleanTel)도 같은 규칙으로 한 번 더 거른다."""
    first = re.split(r"[,~/(]", tel)[0]
    groups = [g for g in re.split(r"[^0-9]+", first) if g]
    # "031-02-371-0052"처럼 지역번호가 두 번 붙었으면 앞의 것을 뺀다 (네 마디 이상일 때만).
    while len(groups) > 3 and groups[0].startswith("0") and re.match(r"0[1-9]", groups[1]):
        groups.pop(0)
    digits = "".join(groups)
    if len(digits) < 7 or len(digits) > 12:
        return ""
    # 지역번호(02, 0xx) 뒤가 모두 0이거나, "052-000-0001"처럼 가운데 마디가 모두 0이면 자리표시 번호다.
    rest = digits[2:] if digits.startswith("02") else digits[3:] if digits.startswith("0") else digits
    if set(rest) <= {"0"} or (len(groups) >= 3 and set(groups[1]) == {"0"}):
        return ""
    return "-".join(groups)


def merge_duplicates(rows: list[list]) -> list[list]:
    """이름과 주소가 같은 약국은 한 줄로 합친다. 영업시간 칸이 더 많이 찬 줄을 남기고,
    그 줄에 전화가 없으면 다른 줄의 전화를 쓴다. 순서는 처음 나온 자리를 따른다."""
    groups: dict[tuple[str, str], list[list]] = {}
    for row in rows:
        groups.setdefault((row[0], row[1]), []).append(row)
    merged = []
    for same in groups.values():
        best = list(max(same, key=lambda r: (sum(1 for d in r[5].split(",") if d), bool(r[2]))))
        if not best[2]:
            best[2] = next((r[2] for r in same if r[2]), "")
        merged.append(best)
    return merged


def build(items: list[dict], fetched_on: dt.date) -> None:
    herbal = [i for i in items if is_herbal(i.get("dutyName", ""))]
    found = [r for r in (to_app_row(i) for i in items if not is_herbal(i.get("dutyName", ""))) if r]
    rows = merge_duplicates(found)
    holidays = json.loads(HOLIDAYS_RAW.read_text(encoding="utf-8")) if HOLIDAYS_RAW.exists() else []
    data = {
        "source": f"국립중앙의료원 전국 약국 정보 ({fetched_on.isoformat()} 기준)",
        "holidays": holidays,
        "pharmacies": rows,
    }
    APP_OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size = APP_OUT.stat().st_size / 1024 / 1024
    print(
        f"앱 데이터: {APP_OUT.relative_to(ROOT)} ({len(rows)}곳, 한약국 {len(herbal)}곳"
        f"·좌표 없는 {len(items) - len(herbal) - len(found)}곳 제외, 겹친 {len(found) - len(rows)}줄 합침, {size:.1f}MB)"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from-raw", action="store_true", help="받아 둔 원본으로 앱 데이터만 다시 만든다")
    args = parser.parse_args()
    if args.from_raw:
        items = json.loads(RAW.read_text(encoding="utf-8"))
        # 기준일은 원본을 받은 날이다.
        fetched_on = dt.date.fromtimestamp(RAW.stat().st_mtime)
    else:
        try:
            items = download()
        except RuntimeError as err:
            sys.exit(str(err))
        fetched_on = dt.date.today()
    build(items, fetched_on)


if __name__ == "__main__":
    main()

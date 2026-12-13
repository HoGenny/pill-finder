"""식약처 의약품 회수·판매중지 목록을 받아 앱이 내려받을 recalls.json을 만든다.

GitHub Actions(.github/workflows/recalls.yml)가 매일 실행해 저장소의 data 브랜치에 올리고,
앱은 인증키 없이 그 파일만 받아 내 약통과 맞춰 본다.

준비:
    공공데이터포털에서 아래 API를 활용신청한다. 인증키는 낱알식별 정보와 같은 키를 쓴다.
      - 식품의약품안전처_의약품 회수·판매중지 정보 (data.go.kr/data/15059114)
    Actions에서는 저장소 Settings > Secrets and variables > Actions에 DATA_GO_KR_SERVICE_KEY로 넣는다.

실행 (저장소 맨 위 폴더에서):
    python3 ml/scripts/fetch_recalls.py                         # ml/data/recalls.json
    python3 ml/scripts/fetch_recalls.py --out out/recalls.json  # Actions에서
"""

from __future__ import annotations

import argparse
import datetime as dt
import importlib.util
import json
import sys
import time
import urllib.error
import urllib.parse
from pathlib import Path

_spec = importlib.util.spec_from_file_location("fetch_pill_info", Path(__file__).with_name("fetch_pill_info.py"))
pill_info = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pill_info)

ROOT = pill_info.ROOT
DEFAULT_OUT = ROOT / "ml" / "data" / "recalls.json"
# 목록 조회에는 제조번호가 없어, 같은 목록을 제조번호까지 주는 상세 조회로 받는다.
URL = "https://apis.data.go.kr/1471000/MdcinRtrvlSleStpgeInfoService05/getMdcinRtrvlSleStpgeItem05"
PAGE_SIZE = 100
# 식약처 API가 잠깐 비정상 응답을 주면 빈 목록이 올라가지 않도록 막는 하한
MIN_EXPECTED = 50


def fetch_all(key: str) -> list[dict]:
    def page(n: int) -> tuple[list[dict], int]:
        query = urllib.parse.urlencode({"serviceKey": key, "pageNo": n, "numOfRows": PAGE_SIZE, "type": "json"})
        items, total = pill_info.extract_items(pill_info.fetch_page_url(f"{URL}?{query}"))
        return [i.get("item", i) if isinstance(i, dict) else i for i in items], total

    items, total = page(1)
    for n in range(2, -(-total // PAGE_SIZE) + 1):
        items.extend(page(n)[0])
        time.sleep(0.1)
    return items


def day(text: str | None) -> str | None:
    """"20261208" → "2026-12-08" """
    text = (text or "").strip()
    return f"{text[:4]}-{text[4:6]}-{text[6:8]}" if len(text) == 8 and text.isdigit() else None


def clean(text: str | None) -> str:
    return " ".join((text or "").split())


def to_recall(item: dict) -> dict:
    """API 항목 → 앱의 Recall (mobile/src/lib/recalls.ts)"""
    lots = ", ".join(x for x in (clean(s) for s in (item.get("MNFCTUR_NO") or "").split(",")) if x)
    recall = {
        "itemSeq": clean(item.get("ITEM_SEQ")) or None,
        "name": clean(item.get("PRDUCT")),
        "company": clean(item.get("ENTRPS")),
        "reason": clean(item.get("RTRVL_RESN")),
        "lots": lots or None,
        "orderedAt": day(item.get("RECALL_COMMAND_DATE")) or day(item.get("RTRVL_CMMND_DT")),
        "forced": item.get("ENFRC_YN") == "Y",
    }
    return {k: v for k, v in recall.items() if v not in (None, "")}


def build(items: list[dict]) -> dict:
    recalls = []
    seen: dict[str, int] = {}
    for item in items:
        recall = to_recall(item)
        if not recall.get("name"):
            continue
        base = f"{recall.get('itemSeq') or recall['name']}-{recall.get('orderedAt') or ''}"
        seen[base] = seen.get(base, 0) + 1
        recall = {"id": base if seen[base] == 1 else f"{base}-{seen[base]}", **recall}
        recalls.append(recall)
    recalls.sort(key=lambda r: r.get("orderedAt") or "", reverse=True)
    updated = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    return {"source": "식품의약품안전처 의약품 회수·판매중지 정보", "updated": updated, "recalls": recalls}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="저장할 파일")
    args = parser.parse_args()

    try:
        items = fetch_all(pill_info.load_service_key())
    except RuntimeError as err:
        sys.exit(str(err))
    except urllib.error.HTTPError as err:
        sys.exit(f"식약처 API가 HTTP {err.code} ({err.reason})로 거절했습니다.")
    except (urllib.error.URLError, TimeoutError) as err:
        reason = getattr(err, "reason", err)
        sys.exit(f"식약처 API에 연결하지 못했습니다: {reason}")
    if len(items) < MIN_EXPECTED:
        sys.exit(f"회수 목록이 {len(items)}건뿐이라 올리지 않습니다 (API 이상 의심).")

    data = build(items)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size = args.out.stat().st_size / 1024
    print(f"회수·판매중지 {len(data['recalls'])}건 → {args.out} ({size:.0f}KB)")


if __name__ == "__main__":
    main()

"""fetch_recalls.py의 변환 로직 확인 (네트워크 없이). 실행: python3 -I ml/scripts/test_fetch_recalls.py"""

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("fetch_recalls", Path(__file__).with_name("fetch_recalls.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

item = {
    "ITEM_SEQ": "202106092",
    "PRDUCT": " 타이레놀정500밀리그람(아세트아미노펜) ",
    "ENTRPS": "켄뷰코리아",
    "RTRVL_RESN": "이물  혼입 우려",
    "MNFCTUR_NO": "A001, A002,,A003 ",
    "RECALL_COMMAND_DATE": "20261208",
    "RTRVL_CMMND_DT": None,
    "ENFRC_YN": "Y",
}
r = m.to_recall(item)
assert r["name"] == "타이레놀정500밀리그람(아세트아미노펜)", r
assert r["reason"] == "이물 혼입 우려"
assert r["lots"] == "A001, A002, A003"
assert r["orderedAt"] == "2026-12-08"
assert r["forced"] is True

# 제조번호·날짜가 없으면 키를 빼고, 날짜는 RTRVL_CMMND_DT로 대신한다
r = m.to_recall({**item, "MNFCTUR_NO": None, "RECALL_COMMAND_DATE": None, "RTRVL_CMMND_DT": "20250101", "ENFRC_YN": "N"})
assert "lots" not in r and r["orderedAt"] == "2025-01-01" and r["forced"] is False

# 같은 품목·날짜가 두 번이면 id가 겹치지 않고, 최근 순으로 정렬하며, 이름 없는 항목은 뺀다
data = m.build([item, item, {**item, "RECALL_COMMAND_DATE": "20240101"}, {**item, "PRDUCT": ""}])
ids = [x["id"] for x in data["recalls"]]
assert ids == ["202106092-2026-12-08", "202106092-2026-12-08-2", "202106092-2024-01-01"], ids
assert data["updated"]

assert m.day("2026120") is None and m.day("abcdefgh") is None
print("ok")

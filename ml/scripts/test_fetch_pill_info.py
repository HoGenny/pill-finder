"""fetch_pill_info.py의 응답 해석과 변환을 네트워크 없이 확인한다.

실행: python3 -I ml/scripts/test_fetch_pill_info.py
"""

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("fetch", Path(__file__).with_name("fetch_pill_info.py"))
fetch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fetch)

ITEM = {
    "ITEM_SEQ": "TEST001",
    "ITEM_NAME": "테스트정",
    "ENTP_NAME": "테스트제약",
    "PRINT_FRONT": "T 1",
    "PRINT_BACK": None,
    "DRUG_SHAPE": "원형",
    "COLOR_CLASS1": "하양",
    "COLOR_CLASS2": None,
    "CHART": "흰색의 원형 정제",
    "CLASS_NAME": "테스트분류",
    "ETC_OTC_NAME": "일반의약품",
    "ITEM_IMAGE": "https://example.invalid/t.jpg",
}

# 1) body.items가 바로 목록인 형태
items, total = fetch.extract_items({"header": {}, "body": {"items": [ITEM], "totalCount": 1}})
assert items == [ITEM] and total == 1

# 2) response.body.items.item 이 하나짜리 객체인 형태
items, total = fetch.extract_items({"response": {"body": {"items": {"item": ITEM}, "totalCount": "1"}}})
assert items == [ITEM] and total == 1

# 3) 결과가 없는 형태
assert fetch.extract_items({"body": {"items": "", "totalCount": 0}}) == ([], 0)

# 4) 앱 형태로 변환: None은 빈 문자열, 이미지가 있으면 imageUrl
pill = fetch.to_app_pill(ITEM)
assert pill["id"] == "TEST001" and pill["imprintBack"] == "" and pill["colorBack"] == ""
assert pill["imageUrl"] == "https://example.invalid/t.jpg"
assert "imageUrl" not in fetch.to_app_pill({**ITEM, "ITEM_IMAGE": ""})

print("ok: 4개 확인 통과")

"""fetch_pharmacy.py의 응답 해석과 변환을 네트워크 없이 확인한다.

실행: python3 -I ml/scripts/test_fetch_pharmacy.py
"""

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("fetch", Path(__file__).with_name("fetch_pharmacy.py"))
fetch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fetch)

PAGE = """<?xml version="1.0" encoding="UTF-8"?>
<response><header><resultCode>00</resultCode><resultMsg>NORMAL SERVICE.</resultMsg></header>
<body><items><item>
<dutyName> 테스트약국 </dutyName><dutyAddr>서울특별시 어딘가 1   </dutyAddr><dutyTel1>02-000-0000</dutyTel1>
<dutyTime1s>0900</dutyTime1s><dutyTime1c>1900</dutyTime1c>
<dutyTime6s>930</dutyTime6s><dutyTime6c>1300</dutyTime6c>
<dutyTime7s>1000</dutyTime7s><dutyTime7c>2500</dutyTime7c>
<dutyTime8s>0900</dutyTime8s><dutyTime8c>0900</dutyTime8c>
<wgs84Lat>37.4979</wgs84Lat><wgs84Lon>127.0276</wgs84Lon>
</item><item><dutyName>좌표없음약국</dutyName></item></items>
<numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>2</totalCount></body></response>"""

# 1) 정상 응답
items, total = fetch.parse_page(PAGE)
assert total == 2 and len(items) == 2
assert items[0]["dutyName"] == "테스트약국"  # findtext 뒤 strip and items[0]["dutyTime2s"] == ""

# 2) 영업시간: 세 자리 보정, 자정 넘김 유지, 여는 시각=닫는 시각은 쉬는 날로
row = fetch.to_app_row(items[0])
# 전화 "02-000-0000"은 자리표시 번호라 빈칸이 된다.
assert row == ["테스트약국", "서울특별시 어딘가 1", "", 3749790, 12702760,
               "09001900,,,,,09301300,10002500,"], row

# 3) 좌표 없는 약국은 뺀다
assert fetch.to_app_row(items[1]) is None

# 4) 인증 오류 응답
ERROR = """<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</errMsg>
</cmmMsgHeader></OpenAPI_ServiceResponse>"""
try:
    fetch.parse_page(ERROR)
    raise AssertionError("오류 응답을 통과시켰습니다")
except RuntimeError as err:
    assert "SERVICE_KEY_IS_NOT_REGISTERED_ERROR" in str(err)

# 5) 공휴일: 쉬는 날만
HOLIDAYS = """<response><header><resultCode>00</resultCode></header><body><items>
<item><dateName>기독탄신일</dateName><isHoliday>Y</isHoliday><locdate>20261225</locdate></item>
<item><dateName>어떤 기념일</dateName><isHoliday>N</isHoliday><locdate>20261226</locdate></item>
</items></body></response>"""
assert fetch.parse_holidays(HOLIDAYS) == ["2026-12-25"]

# 6) 한약국은 확실한 이름만 뺀다
for name in ["경희당한약국", "동의보감한약국", "정담 한약국", "한약국", "청호한한약국", "분당경희한약약국", "경희한방한약국", "혜민원한약국"]:
    assert fetch.is_herbal(name), name
for name in ["행복한약국", "건강한약국", "대한약국", "편한약국", "시원한약국", "새한약국", "온누리약국", "365강남역약국"]:
    assert not fetch.is_herbal(name), name

# 7) 전화: 첫 번호만, 자리표시 번호는 빈칸
for tel, want in [
    ("031-8015-5105,7", "031-8015-5105"),
    ("031-987-0507~8", "031-987-0507"),
    ("031)5173-0405", "031-5173-0405"),
    ("563-6490(팩스겸용)", "563-6490"),
    ("031-02-371-0052", "02-371-0052"),
    ("051.611.1898", "051-611-1898"),
    ("0507-1371-3891", "0507-1371-3891"),
    ("023037311", "023037311"),
    ("1566-0768", "1566-0768"),
    ("062-375-0000", "062-375-0000"),
    ("031-000-0000", ""),
    ("031-0000-0000", ""),
    ("02-0000-0000", ""),
    ("051000000", ""),
    ("031-00-0000", ""),
    ("052-000-0001", ""),
    ("041-042-826-6488", "042-826-6488"),
    ("054-054-0054", "054-054-0054"),
    ("053-5", ""),
    ("", ""),
]:
    assert fetch.clean_tel(tel) == want, (tel, fetch.clean_tel(tel))

# 8) 이름과 주소가 같은 줄은 하나로: 영업시간이 더 찬 줄, 전화는 있는 쪽
A = ["가약국", "서울 1", "", 1, 2, ",,,,,,,"]
B = ["가약국", "서울 1", "02-123-4567", 1, 2, "09001800,,,,,,,"]
C = ["가약국", "서울 1", "", 1, 2, "09001800,09001800,,,,,,"]
D = ["나약국", "서울 2", "02-765-4321", 3, 4, "09001800,,,,,,,"]
assert fetch.merge_duplicates([A, D, B, C]) == [["가약국", "서울 1", "02-123-4567", 1, 2, "09001800,09001800,,,,,,"], D]
assert C[2] == ""  # 원래 줄은 바꾸지 않는다

print("ok")

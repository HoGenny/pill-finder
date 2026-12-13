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
assert row == ["테스트약국", "서울특별시 어딘가 1", "02-000-0000", 3749790, 12702760,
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

print("ok")

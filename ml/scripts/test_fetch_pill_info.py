"""fetch_pill_info.py의 응답 해석과 변환을 네트워크 없이 확인한다.

실행: python3 -I ml/scripts/test_fetch_pill_info.py
"""

import contextlib
import http.client
import importlib.util
import io
import socketserver
import threading
import types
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

# 5) 서버가 응답 없이 끊거나 받는 중에 끊기면 다시 시도하고, 끝까지 안 되면 그 오류를 올린다
class Server(socketserver.BaseRequestHandler):
    replies: list[bytes] = []
    hits = 0

    def handle(self):
        self.request.recv(65536)
        Server.hits += 1
        self.request.sendall(Server.replies.pop(0) if Server.replies else b"")


waits: list[float] = []
fetch.time = types.SimpleNamespace(sleep=waits.append)
with socketserver.TCPServer(("127.0.0.1", 0), Server) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    cut = b"HTTP/1.1 200 OK\r\nContent-Length: 99\r\n\r\n{"
    Server.replies = [b"", cut, b'HTTP/1.1 200 OK\r\nContent-Length: 8\r\n\r\n{"a": 1}']
    with contextlib.redirect_stderr(io.StringIO()):
        assert fetch.fetch_page_url(url) == {"a": 1}
        assert Server.hits == 3 and waits == [2, 4], (Server.hits, waits)

        Server.hits = 0
        try:
            fetch.fetch_page_url(url)
            raise SystemExit("끊긴 채로 끝났는데 오류가 나지 않았습니다")
        except http.client.RemoteDisconnected as err:
            assert isinstance(err, fetch.NETWORK_ERRORS)
        assert Server.hits == fetch.RETRIES, Server.hits
    server.shutdown()

print("ok: 5개 확인 통과")

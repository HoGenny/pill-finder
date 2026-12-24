"""식약처 DUR(의약품안전사용서비스) 정보와 제품 주성분을 받아 앱의 약 상세에 보여 줄 주성분 데이터를 만든다.

준비:
    공공데이터포털에서 아래 세 API를 활용신청한다. 인증키는 낱알식별 정보와 같은 ml/.env 키를 쓴다.
      - 식품의약품안전처_의약품 제품 허가정보               (data.go.kr/data/15095677)
      - 식품의약품안전처_의약품안전사용서비스(DUR)성분정보  (data.go.kr/data/15056780)
      - 식품의약품안전처_의약품안전사용서비스(DUR)품목정보  (data.go.kr/data/15059486)

실행 (저장소 맨 위 폴더에서, 낱알식별 정보를 먼저 받아 둔 뒤):
    python3 ml/scripts/fetch_dur.py              # 받기 + 앱 데이터 만들기 (약 3분)
    python3 ml/scripts/fetch_dur.py --from-raw   # 받아 둔 원본으로 앱 데이터만 다시 만들기

결과:
    ml/data/dur_*_raw.json, ml/data/ingredients_raw.json   API 원본
    ml/data/dur.json                                       성분·금기 데이터 (앱에는 넣지 않는다)
    mobile/src/data/ingredients.json                       앱이 읽는 제품별 주성분
"""

from __future__ import annotations

import argparse
import datetime as dt
import importlib.util
import json
import re
import sys
import time
import urllib.parse
from pathlib import Path

# 인증키 읽기, 쪽 받기, 응답 풀기는 낱알식별 스크립트와 같다.
_spec = importlib.util.spec_from_file_location("fetch_pill_info", Path(__file__).with_name("fetch_pill_info.py"))
pill_info = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pill_info)

ROOT = pill_info.ROOT
DATA = ROOT / "ml" / "data"
PILLS = ROOT / "mobile" / "src" / "data" / "pills.json"
DUR_OUT = DATA / "dur.json"
APP_OUT = ROOT / "mobile" / "src" / "data" / "ingredients.json"

BASE = "https://apis.data.go.kr/1471000"
SOURCES = {
    # 성분 조합 단위 병용금기 (약 1,800쌍)
    "dur_usjnt": (f"{BASE}/DURIrdntInfoService03/getUsjntTabooInfoList02", 100),
    # 효능군 중복 주의 성분 (약 430개)
    "dur_efcy": (f"{BASE}/DURIrdntInfoService03/getEfcyDplctInfoList02", 100),
    # 제품별 주성분 (약 12만 줄)
    "ingredients": (f"{BASE}/DrugPrdtPrmsnInfoService08/getDrugPrdtMcpnDtlInq08", 500),
}


def fetch_all(key: str, url: str, page_size: int) -> list[dict]:
    def page(n: int) -> tuple[list[dict], int]:
        query = urllib.parse.urlencode({"serviceKey": key, "pageNo": n, "numOfRows": page_size, "type": "json"})
        for attempt in range(1, 4):
            try:
                items, total = pill_info.extract_items(pill_info.fetch_page_url(f"{url}?{query}"))
                # DUR 성분정보는 항목마다 {"item": {...}}로 한 번 더 싸서 보낸다.
                return [i.get("item", i) if isinstance(i, dict) else i for i in items], total
            except RuntimeError:
                if attempt == 3:
                    raise
                time.sleep(attempt * 2)
        raise AssertionError("unreachable")

    items, total = page(1)
    pages = -(-total // page_size) if total else 1
    for n in range(2, pages + 1):
        items.extend(page(n)[0])
        if n % 50 == 0:
            print(f"  {n}/{pages}쪽, 지금까지 {len(items)}개")
        time.sleep(0.1)
    return items


def download() -> None:
    key = pill_info.load_service_key()
    DATA.mkdir(parents=True, exist_ok=True)
    for name, (url, page_size) in SOURCES.items():
        print(f"{name} 받는 중...")
        items = fetch_all(key, url, page_size)
        out = DATA / f"{name}_raw.json"
        out.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"  원본 저장: {out.relative_to(ROOT)} ({len(items)}개)")

CODE = re.compile(r"\[([A-Z]\d+)\]([^/\[]*)")


def codes(text: str | None) -> list[tuple[str, str]]:
    """"[M040353]아세트아미노펜/[M223183]카페인무수물" → [("M040353", "아세트아미노펜"), ...]"""
    return [(c, n.strip()) for c, n in CODE.findall(text or "")]


def kor_name(text: str) -> str:
    """"Anhydrous Caffeine(카페인무수물)" → "카페인무수물" """
    m = re.search(r"\(([^()]*)\)\s*$", text)
    return (m.group(1) if m else text).strip()


def squash(text: str) -> str:
    return re.sub(r"\s+", "", text)


class Ingredients:
    """주성분 코드(M…)를 '같은 성분'끼리 묶는다. DUR 단일 성분의 ORI에 함께 적힌 염·제형 코드는 같은 성분이다."""

    def __init__(self) -> None:
        self.parent: dict[str, str] = {}
        self.label: dict[str, str] = {}

    def find(self, code: str) -> str:
        self.parent.setdefault(code, code)
        while self.parent[code] != code:
            self.parent[code] = self.parent[self.parent[code]]
            code = self.parent[code]
        return code

    def union(self, codes_: list[str], label: str) -> None:
        roots = [self.find(c) for c in codes_]
        for r in roots[1:]:
            self.parent[r] = roots[0]
        self.label[roots[0]] = label


def dur_definitions(usjnt: list[dict], efcy: list[dict]) -> dict[tuple[str, str], dict]:
    """DUR 성분 하나((성분코드, 복합구성) 쌍)마다 이름과 구성 성분별 주성분 코드 묶음을 만든다."""
    raw: dict[tuple[str, str], tuple[str, str, str]] = {}  # key → (한글명, 복합구성, ORI)
    for u in usjnt:
        raw[(u["INGR_CODE"], u["MIX"] or "")] = (u["INGR_KOR_NAME"], u["MIX"] or "", u["ORI"] or "")
        raw[(u["MIXTURE_INGR_CODE"], u["MIXTURE_MIX"] or "")] = (
            u["MIXTURE_INGR_KOR_NAME"], u["MIXTURE_MIX"] or "", u["MIXTURE_ORI"] or "")
    for e in efcy:
        raw[(e["INGR_CODE"], e["MIX_INGR"] or "")] = (e["INGR_NAME"], e["MIX_INGR"] or "", e["ORI_INGR"] or "")

    # 단일 성분: 성분코드 → 주성분 코드들
    single = {code: {m for m, _ in codes(ori)} for (code, mix), (_, _, ori) in raw.items() if not mix}

    defs = {}
    for (code, mix), (name, _, ori) in raw.items():
        if not mix:
            defs[(code, mix)] = {"code": code, "name": name, "parts": [single[code]]}
            continue
        # 복합: ORI에 섞여 있는 주성분 코드를 이름으로 각 구성 성분에 나눠 준다.
        part_codes = [code] + [c for c, _ in codes(mix)]
        part_names = [name] + [kor_name(n) for _, n in codes(mix)]
        parts = [set(single.get(c, ())) for c in part_codes]
        known = set().union(*parts)
        for m, m_name in codes(ori):
            if m in known:  # 단일 성분 정보로 이미 어느 구성 성분인지 안다.
                continue
            hits = [i for i, n in enumerate(part_names) if n and squash(n) in squash(m_name)]
            empty = [i for i, part in enumerate(parts) if not part]
            if hits:
                target = max(hits, key=lambda i: len(part_names[i]))
            elif len(empty) == 1:
                target = empty[0]
            else:
                continue  # 어느 성분인지 알 수 없는 코드는 버린다. (잘못 붙이면 엉뚱한 약에 금기가 뜬다)
            parts[target].add(m)
        label = "·".join([name] + [n for n in part_names[1:]])
        defs[(code, mix)] = {"code": code, "name": label, "parts": parts}
    return defs


def contains(parts: list[set[str]], product: set[str]) -> bool:
    """제품 주성분에 DUR 성분의 구성 성분이 하나도 빠짐없이 들어 있는지."""
    return all(part & product for part in parts)


def build() -> None:
    usjnt = [u for u in load("dur_usjnt") if u.get("DEL_YN") != "삭제"]
    efcy = [e for e in load("dur_efcy") if e.get("DEL_YN") != "삭제"]
    rows = load("ingredients")
    pill_ids = {p["id"] for p in json.loads(PILLS.read_text(encoding="utf-8"))}

    defs = dur_definitions(usjnt, efcy)

    # 같은 성분 묶기: DUR 단일 성분의 염·제형 코드들
    same = Ingredients()
    for d in defs.values():
        if len(d["parts"]) == 1 and d["parts"][0]:
            same.union(sorted(d["parts"][0]), d["name"])

    # 제품별 주성분
    product_m: dict[str, set[str]] = {}
    m_name: dict[str, str] = {}
    for r in rows:
        seq, m = str(r.get("ITEM_SEQ") or ""), r.get("MTRAL_CODE")
        if seq in pill_ids and m:
            product_m.setdefault(seq, set()).add(m)
            m_name.setdefault(m, (r.get("MTRAL_NM") or "").strip())

    # 성분 목록(이름)과 DUR 성분 목록에 번호를 매긴다.
    ingr_index: dict[str, int] = {}
    ingr_names: list[str] = []

    def ingr(m: str) -> int:
        root = same.find(m)
        if root not in ingr_index:
            ingr_index[root] = len(ingr_names)
            ingr_names.append(same.label.get(root) or m_name.get(m) or m)
        return ingr_index[root]

    dur_keys = sorted(defs)
    dur_index = {k: i for i, k in enumerate(dur_keys)}

    groups: list[str] = []
    dur_group: dict[int, int] = {}
    for e in efcy:
        # 원본 이름 끝에 공백이 붙은 것이 있다 ("CCB:Dihydro pyridines ").
        g = (e.get("SERS_NAME") or e.get("EFFECT_CODE") or "").strip()
        if g not in groups:
            groups.append(g)
        dur_group[dur_index[(e["INGR_CODE"], e["MIX_INGR"] or "")]] = groups.index(g)

    # 주성분 코드 → 그 코드를 가진 DUR 성분 (빨리 찾기용)
    by_m: dict[str, set[int]] = {}
    for k, d in defs.items():
        for m in set().union(*d["parts"]):
            by_m.setdefault(m, set()).add(dur_index[k])

    products = {}
    for seq, ms in sorted(product_m.items()):
        candidates = set().union(*(by_m.get(m, set()) for m in ms))
        # 제품이 DUR 성분의 구성 성분을 모두 가지고 있으면 해당한다. (복합제 안의 단일 성분도 포함)
        matched = sorted(i for i in candidates if contains(defs[dur_keys[i]]["parts"], ms))
        products[seq] = [sorted({ingr(m) for m in ms}), matched]

    reasons: list[str] = []
    pairs = set()
    for u in usjnt:
        a = dur_index[(u["INGR_CODE"], u["MIX"] or "")]
        b = dur_index[(u["MIXTURE_INGR_CODE"], u["MIXTURE_MIX"] or "")]
        reason = re.sub(r"\s+", " ", u.get("PROHBT_CONTENT") or "").strip()
        if reason not in reasons:
            reasons.append(reason)
        pairs.add((min(a, b), max(a, b), reasons.index(reason)))

    # 데이터 기준일: 원본을 받은 날 (세 원본 중 가장 먼저 받은 날).
    fetched = min(dt.date.fromtimestamp((DATA / f"{name}_raw.json").stat().st_mtime) for name in SOURCES)

    dur = {
        "source": "식품의약품안전처 DUR 성분정보·의약품 제품 허가정보",
        "date": fetched.isoformat(),
        "ingredients": ingr_names,
        "dur": [[defs[k]["name"], dur_group.get(i, -1)] for i, k in enumerate(dur_keys)],
        "groups": groups,
        "reasons": reasons,
        "pairs": sorted(pairs),
        "products": products,
    }
    DUR_OUT.write_text(json.dumps(dur, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    # 앱에는 주성분 이름만 넣는다. 병용금기 데이터는 넣지 않는다.
    app = {
        "source": "식품의약품안전처 의약품 제품 허가정보",
        "date": fetched.isoformat(),
        "ingredients": ingr_names,
        "products": {seq: ingr_ids for seq, (ingr_ids, _) in products.items()},
    }
    APP_OUT.write_text(json.dumps(app, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size_kb = APP_OUT.stat().st_size / 1000
    print(
        f"앱 데이터 저장: {APP_OUT.relative_to(ROOT)} ({size_kb:.0f}KB) · 제품 {len(products)}개, "
        f"성분 {len(ingr_names)}개, DUR 성분 {len(dur_keys)}개, 병용금기 {len(pairs)}쌍"
    )


def load(name: str) -> list[dict]:
    path = DATA / f"{name}_raw.json"
    if not path.exists():
        sys.exit(f"{path.relative_to(ROOT)}이 없습니다. --from-raw 없이 먼저 받아 주세요.")
    return json.loads(path.read_text(encoding="utf-8"))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from-raw", action="store_true", help="API를 부르지 않고 ml/data의 원본으로 앱 데이터만 다시 만든다")
    args = parser.parse_args()
    if not args.from_raw:
        download()
    build()


if __name__ == "__main__":
    main()

"""식약처 e약은요(의약품개요정보)를 받아 앱의 "술과 약", "두통·생리통 성분 안내" 데이터로 만든다.

앱은 약을 고르거나 권하지 않는다. 식약처가 공개한 설명서 문장을 그대로 모아 보여 줄 뿐이다.

준비:
    공공데이터포털에서 아래 API를 활용신청한다. 인증키는 낱알식별 정보와 같은 ml/.env 키를 쓴다.
      - 식품의약품안전처_의약품개요정보(e약은요) (data.go.kr/data/15075057)

실행 (저장소 맨 위 폴더에서, 낱알식별 정보와 DUR 데이터를 먼저 만들어 둔 뒤):
    python3 ml/scripts/fetch_easy_drug.py             # 받기 + 앱 데이터 만들기 (약 1분)
    python3 ml/scripts/fetch_easy_drug.py --from-raw  # 받아 둔 원본으로 앱 데이터만 다시 만들기

결과:
    ml/data/easy_raw.json          API 원본
    mobile/src/data/easy.json      앱이 읽는 데이터
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import importlib.util
import json
import re
import sys
import time
import urllib.parse
from collections import Counter
from pathlib import Path

_spec = importlib.util.spec_from_file_location("fetch_pill_info", Path(__file__).with_name("fetch_pill_info.py"))
pill_info = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pill_info)

ROOT = pill_info.ROOT
RAW = ROOT / "ml" / "data" / "easy_raw.json"
PILLS = ROOT / "mobile" / "src" / "data" / "pills.json"
DUR = ROOT / "mobile" / "src" / "data" / "dur.json"
APP_OUT = ROOT / "mobile" / "src" / "data" / "easy.json"

URL = "https://apis.data.go.kr/1471000/DrbEasyDrugInfoService/getDrbEasyDrugList"
PAGE_SIZE = 100
# 식약처 API가 잠깐 비정상 응답을 주면 빈 데이터로 덮어쓰지 않도록 막는 하한
MIN_EXPECTED = 4000

# 설명서 문장을 주제별로 고른다. 앞의 것일수록 먼저 보여 준다.
TOPICS: dict[str, re.Pattern[str]] = {
    # '수술', '우회로술'의 술은 빼고, 낱말로 쓴 술(술을, 술과 …)만
    "alcohol": re.compile(r"음주|알코올|알콜|(?<![가-힣])술(?=[을과이은도,\s)]|$)"),
    "stomach": re.compile(r"위장|위궤양|소화성\s*궤양|위출혈|위·십이지장|위십이지장|위장관|속쓰림"),
    "liver": re.compile(r"간장애|간질환|간 질환|간손상|간 손상|간기능|간 기능|간부전|간독성"),
    "pregnancy": re.compile(r"임부|임신|수유"),
}
# 술 문장으로 잘못 잡히는 말 (성분 이름 등)
NOT_ALCOHOL = re.compile(r"술폰|술파|술린|알코올\s*(?:성분|함유|첨가)")

# 증상별: 효능 문장에 이 말이 있으면 그 증상에 쓰는 약으로 본다.
SYMPTOMS: dict[str, re.Pattern[str]] = {
    "headache": re.compile(r"두통"),
    "period": re.compile(r"생리통|월경통|월경곤란"),
}
# 두통이 다른 병의 증상으로만 적힌 약은 뺀다: 종합감기약("감기의 제증상(콧물, 코막힘, …두통)"),
# 멀미약, 혈액순환개선제(은행잎 등 "이명, 두통"). 해열진통제의 "감기로 인한 발열 및 동통"은 남긴다.
OTHER_USE = re.compile(r"콧물|코막힘|멀미|순환장애|이명|어지러움|현기증|감기(?!로\s*인한)")

# 진통 성분 계열. 약 하나에 여러 개가 있으면 앞의 것으로 묶는다. 어느 계열도 아닌 약은 주성분 조합으로 묶는다.
FAMILIES = ["아세트아미노펜", "이부프로펜", "덱시부프로펜", "나프록센", "아스피린", "클로닉신", "이소프로필안티피린", "에텐자미드"]
TOPIC_LIMIT = 3  # 성분 묶음마다 주제별 문장 수
# 수출 전용으로 허가된 약 (이름에 '(수출용)'). 국내에서는 팔지 않으므로 약 목록에서 뺀다.
# '(수출명: …)'은 국내에서도 파는 약이 수출할 때 쓰는 다른 이름이라 남긴다.
EXPORT_ONLY = re.compile(r"수출용")


def export_only(name: str | None) -> bool:
    return bool(EXPORT_ONLY.search(name or ""))


def fetch_all(key: str) -> list[dict]:
    def page(n: int) -> tuple[list[dict], int]:
        query = urllib.parse.urlencode({"serviceKey": key, "pageNo": n, "numOfRows": PAGE_SIZE, "type": "json"})
        for attempt in range(1, 4):
            try:
                return pill_info.extract_items(pill_info.fetch_page_url(f"{URL}?{query}"))
            except RuntimeError:
                if attempt == 3:
                    raise
                time.sleep(attempt * 2)
        raise AssertionError("unreachable")

    items, total = page(1)
    pages = -(-total // PAGE_SIZE) if total else 1
    for n in range(2, pages + 1):
        items.extend(page(n)[0])
        time.sleep(0.1)
    return items


def clean(text: str | None) -> str:
    """HTML 꺼풀과 줄바꿈을 걷어 낸 한 줄 글."""
    text = html.unescape(text or "")
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def sentences(text: str | None) -> list[str]:
    """설명서 글을 문장으로 나눈다. e약은요 문장은 '…십시오.'처럼 끝나고, 마침표 뒤에 띄어쓰기가 없을 때도 있다."""
    out = []
    for part in re.split(r"(?<=[다오요]\.)\s*", clean(text)):
        part = part.strip()
        if 8 <= len(part) <= 300:
            out.append(part)
    return out


def sentence_key(text: str) -> str:
    """띄어쓰기만 다른 문장('세잔'과 '세 잔', '복용시'와 '복용 시')을 같은 것으로 본다."""
    return re.sub(r"\s+", "", text)


def same_sentence(a: str, b: str) -> bool:
    return sentence_key(a) == sentence_key(b)


def top_sentences(counter: Counter) -> list[str]:
    """여러 약에 공통으로 적힌 문장을 먼저, 같으면 짧은 문장을 먼저 고른다 (긴 금기 목록보다 핵심 문장)."""
    merged: dict[str, tuple[int, str]] = {}
    for text, n in counter.items():
        key = sentence_key(text)
        count, best = merged.get(key, (0, text))
        merged[key] = (count + n, best if len(best) <= len(text) else text)
    ranked = sorted(merged.values(), key=lambda v: (-v[0], len(v[1]) > 160, len(v[1])))
    return [text for _, text in ranked[:TOPIC_LIMIT]]


def topic_sentences(item: dict) -> dict[str, list[str]]:
    """설명서(경고·주의·상호작용)에서 주제별 문장을 모은다."""
    found: dict[str, list[str]] = {}
    for field in ("atpnWarnQesitm", "atpnQesitm", "intrcQesitm"):
        for s in sentences(item.get(field)):
            for topic, pattern in TOPICS.items():
                if not pattern.search(s):
                    continue
                if topic == "alcohol" and NOT_ALCOHOL.search(s) and not re.search(r"음주|술을|술\s", s):
                    continue
                bucket = found.setdefault(topic, [])
                if all(same_sentence(s, b) is False for b in bucket):
                    bucket.append(s)
    return found


def symptoms_of(item: dict) -> list[str]:
    efcy = clean(item.get("efcyQesitm"))
    if OTHER_USE.search(efcy):
        return []
    return [name for name, pattern in SYMPTOMS.items() if pattern.search(efcy)]


def build(raw: list[dict]) -> dict:
    pills = {p["id"]: p for p in json.loads(PILLS.read_text(encoding="utf-8"))}
    dur = json.loads(DUR.read_text(encoding="utf-8"))
    ingredient_names: list[str] = dur["ingredients"]
    products: dict[str, list] = dur["products"]

    # 1) 약 하나마다: 술 관련 문장 (내 약통·약 정보 화면에서 쓴다)
    alcohol: dict[str, list[str]] = {}
    # 2) 두통·생리통 진통제 성분 묶음: 같은 계열(없으면 같은 주성분 조합)의 약끼리 모은다.
    #    진통제 효능에는 두통과 생리통이 대개 함께 적혀 있어 한 목록으로 만들고, 약마다 어느 증상이 적혔는지 남긴다.
    groups: dict[tuple[str, ...], dict] = {}
    covered = 0
    updated = ""

    for item in raw:
        seq = str(item.get("itemSeq") or "")
        pill = pills.get(seq)
        if not pill:
            continue  # 낱알식별 목록에 없는 약(시럽·연고 등)은 앱에서 열 화면이 없다
        covered += 1
        updated = max(updated, str(item.get("updateDe") or ""))
        topics = topic_sentences(item)
        if topics.get("alcohol"):
            alcohol[seq] = topics["alcohol"]

        if not pill.get("otc", "").startswith("일반"):
            continue  # 증상 안내에는 처방 없이 사는 일반의약품만
        if export_only(pill.get("name")) or export_only(item.get("itemName")):
            continue  # 국내에서 팔지 않는 수출용 약은 목록에 넣지 않는다
        product = products.get(seq)
        if not product or not product[0]:
            continue  # 주성분을 모르면 묶을 수 없다
        symptoms = symptoms_of(item)
        if not symptoms:
            continue
        names = sorted({ingredient_names[i] for i in product[0]})
        # '아세트아미노펜 제피세립'처럼 제형 이름이 붙은 성분도 같은 계열
        family = next((f for f in FAMILIES if any(n.startswith(f) for n in names)), None)
        # 진통 계열이 아닌 약은 생리통 진경제(부틸스코폴라민 등)만 남긴다. 두통만 적힌 한방 감기약 등은 뺀다.
        if family is None and "period" not in symptoms:
            continue
        key = (family,) if family else tuple(names)
        group = groups.setdefault(
            key, {"family": family, "products": [], "combos": {}, "only": {}, "topics": {t: Counter() for t in TOPICS}}
        )
        group["products"].append(seq)
        others = [n for n in names if n != family] if family else []
        if others:
            group["combos"][seq] = others
        if len(symptoms) == 1:
            group["only"][seq] = symptoms[0]
        for topic, found in topics.items():
            group["topics"][topic].update(found)

    pain = []
    # 계열 먼저 (FAMILIES 순서가 아니라 가나다순: 순서가 권하는 순위로 읽히지 않게), 그다음 기타 성분
    for key, group in sorted(groups.items(), key=lambda kv: (kv[1]["family"] is None, kv[0])):
        notes = {topic: top_sentences(counter) for topic, counter in group["topics"].items() if counter}
        products_ = sorted(group["products"], key=lambda seq: (seq in group["combos"], pills[seq]["name"]))
        counts = {s: sum(1 for seq in products_ if group["only"].get(seq, s) == s) for s in SYMPTOMS}
        pain.append(
            {
                "name": group["family"] or "+".join(key),
                "family": group["family"] is not None,
                # 그 성분만 든 약이 앞, 다른 성분이 함께 든 약(combos: 약 → 함께 든 성분)이 뒤
                "products": products_,
                "combos": group["combos"],
                # 효능에 두 증상 중 하나만 적힌 약: 약 → 'headache' | 'period'. 없는 약은 둘 다 적혀 있다.
                "only": group["only"],
                # 효능에 그 증상이 적힌 약 수
                "counts": counts,
                "notes": notes,
            }
        )

    print(f"e약은요 {len(raw)}개 중 낱알식별 목록에 있는 약 {covered}개, 술 관련 문장이 있는 약 {len(alcohol)}개")
    for g in pain:
        print(f"  {g['name']}: 약 {len(g['products'])}개, 두통 {g['counts']['headache']} · 생리통 {g['counts']['period']}")

    return {
        "source": "식품의약품안전처 의약품개요정보(e약은요)",
        "updated": updated or dt.date.today().isoformat(),
        "covered": sorted(str(i.get("itemSeq")) for i in raw if str(i.get("itemSeq")) in pills),
        "alcohol": alcohol,
        "pain": pain,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--from-raw", action="store_true", help="받아 둔 원본으로 앱 데이터만 다시 만든다")
    args = parser.parse_args()

    if args.from_raw:
        raw = json.loads(RAW.read_text(encoding="utf-8"))
    else:
        print("e약은요 받는 중...")
        raw = fetch_all(pill_info.load_service_key())
        if len(raw) < MIN_EXPECTED:
            sys.exit(f"받은 약이 {len(raw)}개뿐이라 멈춥니다 (최소 {MIN_EXPECTED}개). 잠시 뒤 다시 해 보세요.")
        RAW.parent.mkdir(parents=True, exist_ok=True)
        RAW.write_text(json.dumps(raw, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"  원본 저장: {RAW.relative_to(ROOT)} ({len(raw)}개)")

    data = build(raw)
    APP_OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"앱 데이터 저장: {APP_OUT.relative_to(ROOT)} ({APP_OUT.stat().st_size // 1024}KB)")


if __name__ == "__main__":
    main()

/**
 * 약봉투 사진에서 읽은 글자로 약 이름과 먹는 법을 찾는다.
 *
 * 약봉투는 보통 표 모양이다: 약 이름 | 1회 투약량 | 1일 투여횟수 | 총 투약일수.
 * 글자 인식은 표의 칸을 따로따로 돌려주기 때문에, 먼저 같은 높이에 있는 칸을 한 줄로 이어 붙인 뒤
 * 줄마다 식약처 데이터의 약 이름이 들어 있는지 찾는다.
 */

/** 글자 인식 결과 한 칸. 위치는 사진 크기를 1로 둔 비율이고 왼쪽 위가 원점이다. slope는 글줄의 기울기. */
export type TextBox = { text: string; x: number; y: number; width: number; height: number; slope?: number };

export type NamedPill = { id: string; name: string };

export type FoundMed = {
  pillId: string;
  name: string;
  /** 1회에 먹는 양. 예: "1정", "0.5정" */
  dose?: string;
  /** 하루에 먹는 횟수 */
  perDay?: number;
  /** 며칠 치인지 */
  days?: number;
  /** 예: "식후 30분" */
  timing?: string;
  /** 약봉투의 함량과 맞는 약을 찾지 못해 함량이 다를 수 있는 약. 검토 화면에서 확인을 받는다. */
  uncertain?: boolean;
};

/** 사진 전체의 기울기: 긴 글줄들의 기울기 중앙값. 짧은 칸("1", "3")은 기울기가 부정확해서 뺀다. */
function estimateSkew(boxes: TextBox[]): number {
  const slopes = boxes
    .filter((b) => b.slope !== undefined && b.width >= 0.15 && Math.abs(b.slope) < 0.3)
    .map((b) => b.slope!)
    .sort((a, b) => a - b);
  return slopes.length ? slopes[Math.floor(slopes.length / 2)] : 0;
}

/**
 * 같은 높이에 있는 칸끼리 묶어 왼쪽부터 이어 붙인다.
 * 사진이 기울면 오른쪽 칸이 위나 아래로 밀리므로, 기울기만큼 되돌린 높이로 비교한다.
 */
export function joinRows(boxes: TextBox[]): string[] {
  const skew = estimateSkew(boxes);
  const level = (b: TextBox) => b.y + b.height / 2 - skew * (b.x + b.width / 2);
  const sorted = [...boxes].sort((a, b) => level(a) - level(b));
  const rows: TextBox[][] = [];
  for (const box of sorted) {
    const row = rows.find((r) => {
      const first = r[0];
      return Math.abs(level(first) - level(box)) < Math.min(first.height, box.height) * 0.6;
    });
    if (row) row.push(box);
    else rows.push([box]);
  }
  return rows.map((row) =>
    row
      .sort((a, b) => a.x - b.x)
      .map((b) => b.text.trim())
      .join(' '),
  );
}

/** 밀리그램 표기를 mg로 맞추고 영문은 소문자로 바꾼다. 띄어쓰기는 그대로 둔다. */
function unifyUnits(text: string): string {
  return text
    .replace(/밀리그(램|람)/g, 'mg')
    .replace(/마이크로그(램|람)/g, 'μg')
    .toLowerCase();
}

const CLOSER: Record<string, string> = { '(': ')', '[': ']', '{': '}', '<': '>' };

/**
 * 괄호 속 글자를 뺀 약 이름. 괄호가 겹쳐도("스티렌정(애엽95%에탄올연조엑스(20→1))") 바깥 괄호까지 지운다.
 * 대괄호·꺾쇠 속 성분명과 수출명, 괄호 뒤에 붙은 "수출명:…", "군납명:…"도 뺀다.
 * 닫는 괄호는 같은 모양의 여는 괄호만 닫는다("(…8.16->1)"의 ">"는 괄호가 아니다).
 * 다 지우면 아무것도 남지 않는 이름("(수출용)")은 괄호 기호만 뺀다.
 */
export function stripParens(name: string): string {
  let out = '';
  const open: string[] = [];
  for (const ch of name) {
    if (ch in CLOSER) open.push(CLOSER[ch]);
    else if (open.includes(ch)) open.length = open.lastIndexOf(ch);
    else if (open.length === 0 && !')]}>'.includes(ch)) out += ch;
  }
  const at = out.search(/수출명|군납명/);
  if (at > 0) out = out.slice(0, at);
  out = out.trim();
  return out || name.replace(/[()[\]{}<>]/g, '').trim();
}

/** 이름 비교용 키: 괄호 속 성분명과 띄어쓰기를 지운다. */
export function nameKey(name: string): string {
  return unifyUnits(stripParens(name)).replace(/[\s·.,-]/g, '');
}

/** 1회 양의 단위: 캡슐 약은 "캡슐", 나머지는 "정". 약 이름(괄호 밖)으로 본다. */
export function doseUnit(name: string): '정' | '캡슐' {
  return /캡슐|캅셀|캅슐/.test(stripParens(name)) ? '캡슐' : '정';
}

const MIN_KEY_LENGTH = 3;

/** 약 이름 찾기용 색인. 데이터가 2만 5천 개라 한 번만 만든다. */
export function buildIndex(pills: NamedPill[]) {
  const byKey = new Map<string, NamedPill>();
  for (const pill of pills) {
    const key = nameKey(pill.name);
    if (key.length < MIN_KEY_LENGTH) continue;
    // 이름이 같은 약이 여럿이면 처음 것을 쓴다. 사용자가 수정 화면에서 바꿀 수 있다.
    if (!byKey.has(key)) byKey.set(key, pill);
  }
  // 긴 이름부터 맞춰 봐야 "타이레놀정500mg"이 "타이레놀정"보다 먼저 잡힌다.
  const keys = [...byKey.keys()].sort((a, b) => b.length - a.length);
  return { byKey, keys };
}

export type PillIndex = ReturnType<typeof buildIndex>;

/** 띄어쓰기를 뺀 문자열과, 그 글자가 원래 문자열 몇 번째였는지 표를 함께 만든다. */
function compact(text: string): { compacted: string; origin: number[] } {
  let compacted = '';
  const origin: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (/[\s·.,-]/.test(text[i])) continue;
    compacted += text[i];
    origin.push(i);
  }
  return { compacted, origin };
}

/** before: 약 이름 앞 글자(줄 번호 등), after: 약 이름 뒤 글자(먹는 법이 적힌 칸) */
type NameMatch = { pill: NamedPill; before: string; after: string; uncertain?: boolean };

/**
 * 함량 표기: "10mg", "0.5mg", "5/50mg", "100μg", "0.1%".
 * 글자 인식이 0을 O로 읽는 경우("1Omg")도 함량으로 본다. 소문자로 바꾼 글자에 쓴다.
 */
const STRENGTH = /\d[\do]*(?:\.\d+)?(?:\/\d[\do]*(?:\.\d+)?)*\s*(?:mg|μg|mcg|ml|iu|g|%)/g;

/** 줄에서 처음 나오는 함량을 이름 키 모양("10mg", "25mg")으로 돌려준다. */
function strengthOf(text: string): string | undefined {
  const m = text.match(STRENGTH);
  return m ? m[0].replace(/o/g, '0').replace(/[\s.]/g, '') : undefined;
}

/** 키 안에 함량이 숫자 경계에 맞게 들어 있는지. "25mg" 안의 "5mg"는 다른 함량이다. */
function hasStrength(key: string, strength: string): boolean {
  let at = key.indexOf(strength);
  while (at >= 0) {
    if (at === 0 || !/\d/.test(key[at - 1])) return true;
    at = key.indexOf(strength, at + 1);
  }
  return false;
}

/**
 * 띄어쓰기를 뺀 줄 맨 앞의 줄 번호나 글머리 표: "1", "12", "1)", "(1)", "①"~"⑳", "•", "*".
 * ("1.", "- "의 점과 줄표는 띄어쓰기를 뺄 때 함께 빠진다.) 숫자는 뒤에 숫자가 아닌 글자가 올 때만 번호로 본다.
 */
const LEADING_MARK = /^(?:\(?\d{1,2}\)?(?=\D)|[\u2460-\u2473•●○◦▪■□▶>*※])/;

const shortest = (keys: string[]) =>
  keys.reduce<string | undefined>((a, k) => (!a || k.length < a.length ? k : a), undefined);

const isHangul = (ch: string) => /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(ch);
const isLatin = (ch: string) => /[a-z]/.test(ch);

/**
 * 원래 줄의 i번째 글자에서 낱말이 시작하는지. 바로 앞 글자가 같은 글자(한글-한글, 영문-영문)면 낱말 중간이다.
 * "구멘틴정"의 "멘틴정", "글리메피드정"의 "메피드정"처럼 다른 약 이름 속에 든 약 이름을 잡지 않으려고 본다.
 */
function startsWord(text: string, i: number): boolean {
  if (i === 0) return true;
  const prev = text[i - 1];
  const first = text[i];
  return !(isHangul(prev) && isHangul(first)) && !(isLatin(prev) && isLatin(first));
}

/** 키에서 함량 표기가 있는지 */
const hasAnyStrength = (key: string) => strengthOf(key) !== undefined;

/** 줄 앞 대괄호·괄호 표시: "[원외]", "(원내)". 약 이름 앞에서 건너뛴다. */
const LEADING_TAG = /^[[(<][^\])>]{0,6}[\])>]/;

/** 한 줄에서 약 이름을 찾고, 이름 앞뒤의 글자를 따로 돌려준다. */
function matchName(line: string, index: PillIndex): NameMatch | null {
  const text = unifyUnits(line);
  const { compacted, origin } = compact(text);
  if (compacted.length < MIN_KEY_LENGTH) return null;

  // 1) 줄 안에 데이터의 약 이름이 통째로 들어 있는 경우. 이름은 낱말 처음에서 시작해야 한다.
  for (const key of index.keys) {
    let at = compacted.indexOf(key);
    while (at >= 0 && !startsWord(text, origin[at])) at = compacted.indexOf(key, at + 1);
    if (at < 0) continue;
    const start = origin[at];
    const end = origin[at + key.length - 1] + 1;
    const before = text.slice(0, start);
    const after = text.slice(end);
    // 데이터 이름에 함량이 없는데 약봉투에 함량이 적혀 있으면("비씨아토르바스타틴정 40mg"),
    // 같은 이름에 그 함량이 붙은 약을 쓴다. 다른 함량만 있으면 확인이 필요하다고 표시한다.
    const strength = !hasAnyStrength(key) ? strengthOf(after) : undefined;
    if (strength) {
      const siblings = index.keys.filter((k) => k.length > key.length && k.startsWith(key));
      const exact = shortest(siblings.filter((k) => hasStrength(k.slice(key.length), strength)));
      if (exact) return { pill: index.byKey.get(exact)!, before, after };
      if (siblings.some((k) => hasAnyStrength(k.slice(key.length)))) {
        return { pill: index.byKey.get(key)!, before, after, uncertain: true };
      }
    }
    return { pill: index.byKey.get(key)!, before, after };
  }

  // 2) 약봉투에 "우루사정"처럼 이름만 있거나, 데이터와 함량이 다르게 적힌 경우: 그 이름으로 시작하는 약 가운데
  //    약봉투의 함량이 든 것, 없으면 가장 짧은 것. 함량을 맞추지 못했으면 확인이 필요하다고 표시한다.
  //    줄 앞의 번호("1", "1)", "①", "•")와 "[원외]" 같은 표시는 건너뛴다: "1 우루사정 1 3 3".
  //    숫자로 시작하는 약 이름은 데이터에 없다.
  let lead = compacted.match(LEADING_MARK)?.[0] ?? '';
  lead += compacted.slice(lead.length).match(LEADING_TAG)?.[0] ?? '';
  const head = compacted.slice(lead.length).match(/^[^\d\s]*?[가-힣a-z]+(정|캡슐|환)/);
  if (head && head[0].length >= MIN_KEY_LENGTH) {
    const prefix = head[0];
    const end = origin[lead.length + prefix.length - 1] + 1;
    const rest = text.slice(end);
    const strength = strengthOf(rest);
    const candidates = index.keys.filter((key) => key.startsWith(prefix));
    const exact = strength
      ? shortest(candidates.filter((key) => hasStrength(key.slice(prefix.length), strength)))
      : undefined;
    const best = exact ?? shortest(candidates);
    if (best) {
      // 함량이 적혀 있는데 맞는 약이 없거나, 함량 없이 이름만 있는데 함량이 여럿이면 확실하지 않다.
      const uncertain = !exact && (strength !== undefined || candidates.length > 1);
      return { pill: index.byKey.get(best)!, before: '', after: rest, uncertain };
    }
  }
  return null;
}

/** 복용 때. 약봉투 표기("취침전", "식후즉시", "식전 1시간")를 알림 기준과 같은 모양으로 맞춘다. */
const TIMING = /(식후\s*즉시|취침\s*(?:전|시)|자기\s*전|식전|식후|식간|공복)(?:\s*(\d+)\s*(분|시간))?/;

function parseTiming(text: string): string | undefined {
  const m = text.match(TIMING);
  if (!m) return undefined;
  const base = m[1].replace(/\s/g, '');
  if (base === '식후즉시') return '식후 즉시';
  if (base.startsWith('취침') || base.startsWith('자기')) return '취침 전';
  return m[2] ? `${base} ${m[2]}${m[3]}` : base;
}

/** 표 칸의 1회 양으로 받을 수 있는 수: 0.5 단위로 4정까지 */
const isDoseAmount = (n: number) => n > 0 && n <= 4 && Number.isInteger(n * 2);

/** 표 칸이 아닌 숫자: 시간("30분 전", "1시간")과 개수("9정", "2포") */
const NOT_CELL = /\d+(?:\.\d+)?\s*(?:분|시간)(?:\s*[전후])?|\d+(?:\.\d+)?\s*(?:정|캡슐|알|포)/g;

/**
 * 함량("0.5mg", "1Omg")의 숫자를 먹는 법 숫자로 잘못 읽지 않게 지우고,
 * 글자 인식이 숫자 옆의 0을 O로 읽은 경우를 고친다: "3O분" → "30분"
 */
function cleanNumbers(text: string): string {
  return text.replace(STRENGTH, ' ').replace(/(?<=\d)o|o(?=\d)/g, '0');
}

/**
 * 줄에서 먹는 법을 읽는다. after는 약 이름 뒤 글자, before는 약 이름 앞 글자.
 * unit은 약봉투에 단위 없이 수만 적힌 1회 양에 붙일 단위("정", "캡슐").
 */
function parseDosage(after: string, before = '', unit = '정'): Pick<FoundMed, 'dose' | 'perDay' | 'days' | 'timing'> {
  const result: Pick<FoundMed, 'dose' | 'perDay' | 'days' | 'timing'> = {};
  const rest = cleanNumbers(`${before} ${after}`);
  // 함량을 지운 자리 뒤의 "1일", "2회"를 1회 양으로 읽지 않는다: "1회 0.5mg 1일 2회"
  const dose = rest.match(/1\s*회\s*(1\/2|½|\d+(?:\.\d+)?)(?![\d./]|\s*[일회])\s*(정|캡슐|알|포)?/);
  if (dose) result.dose = `${dose[1] === '½' || dose[1] === '1/2' ? '0.5' : dose[1]}${dose[2] ?? unit}`;
  const perDay = rest.match(/(?:1\s*일|하루)\s*(\d)\s*(?:회|번)/);
  if (perDay) result.perDay = Number(perDay[1]);
  const days = rest.match(/(\d+)\s*일\s*분|총\s*(\d+)\s*일/);
  if (days) result.days = Number(days[1] ?? days[2]);
  result.timing = parseTiming(rest);

  // 표 칸만 숫자로 남은 경우: "1 3 3" → 1회 1정, 하루 3번, 3일.
  // 약 이름 뒤 글자에서 복용 때·시간·개수를 지우고, 처음으로 말이 되는 세 수를 쓴다.
  // 뒤에 붙는 총량 칸("1 3 3 9")이나 "식사 30분 후"의 숫자는 표 칸이 아니다.
  if (!dose && !perDay && !days) {
    const cells = cleanNumbers(after)
      .replace(new RegExp(TIMING.source, 'g'), ' ')
      .replace(/½|(?<![\d.])1\/2(?![\d.])/g, ' 0.5 ')
      .replace(NOT_CELL, ' ');
    const nums = (cells.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
    const isCells = (d: number, p: number, t: number) =>
      isDoseAmount(d) && Number.isInteger(p) && p >= 1 && p <= 6 && Number.isInteger(t) && t >= 1 && t <= 180;
    for (let i = 0; i + 3 <= nums.length; i++) {
      const [d, p, t] = nums.slice(i, i + 3);
      if (!isCells(d, p, t)) continue;
      result.dose = `${d}${unit}`;
      result.perDay = p;
      result.days = t;
      break;
    }
  }
  return result;
}

/** 글자 인식 결과 전체에서 약 목록을 만든다. 같은 약이 두 번 나오면 한 번만 넣는다. */
export function parseBag(lines: string[], index: PillIndex): FoundMed[] {
  const whole = lines.join(' ');
  const daysAll = whole.match(/(\d+)\s*일\s*분/);
  const perDayAll = whole.match(/(?:1\s*일|하루)\s*(\d)\s*(?:회|번)/);
  const shared = {
    days: daysAll ? Number(daysAll[1]) : undefined,
    perDay: perDayAll ? Number(perDayAll[1]) : undefined,
    timing: parseTiming(whole),
  };

  const found: FoundMed[] = [];
  for (const line of lines) {
    const match = matchName(line, index);
    if (!match || found.some((m) => m.pillId === match.pill.id)) continue;
    const dosage = parseDosage(match.after, match.before, doseUnit(match.pill.name));
    found.push({
      pillId: match.pill.id,
      name: match.pill.name,
      ...dosage,
      perDay: dosage.perDay ?? shared.perDay,
      days: dosage.days ?? shared.days,
      timing: dosage.timing ?? shared.timing,
      ...(match.uncertain && { uncertain: true }),
    });
  }
  return found;
}

/** "1회 1정 · 하루 3번 · 식후 30분 · 3일분" */
export function describeDosage(med: Omit<FoundMed, 'pillId' | 'name'>, withDays = true): string {
  const parts = [
    med.dose && `1회 ${med.dose}`,
    med.perDay && `하루 ${med.perDay}번`,
    med.timing,
    withDays && med.days && `${med.days}일분`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '먹는 법을 입력해 주세요';
}

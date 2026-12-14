import raw from '@/data/dur.json';

/**
 * `ml/scripts/fetch_dur.py`가 만든 데이터.
 * products: 품목기준코드 → [성분 번호들, DUR 성분 번호들]
 * pairs: [DUR 성분 번호, DUR 성분 번호, 금기 사유 번호] (앞 번호가 작다)
 */
type DurData = {
  source: string;
  /** 원본을 받은 날 "2026-12-13". 예전 데이터에는 없다. */
  date?: string;
  ingredients: string[];
  dur: [name: string, group: number][];
  groups: string[];
  reasons: string[];
  pairs: [number, number, number][];
  products: Record<string, [number[], number[]]>;
};

const data = raw as unknown as DurData;
const pairReason = new Map(data.pairs.map(([a, b, r]) => [`${a}:${b}`, r]));

/** 염·수화물·제형 이름. 이것만 다른 성분은 같은 성분으로 본다. */
const ACIDS = (
  '염산 베실산 말레산 메실산 황산 타르타르산 주석산 푸마르산 숙신산 시트르산 인산 브롬화수소산 히드로브롬산 ' +
  '아세트산 질산 토실산 벤조산 살리실산 캄실산 에실산 락트산 옥살산 아스파르트산 오로트산 히벤즈산'
).split(' ');
const SUFFIX = new RegExp(
  `(?:(?:[0-9.]+|[일이삼사오육칠팔구십반]|세스퀴)*수화물|무수물|(?:${ACIDS.join('|')})염|제피세립|장용과립|과립|세립|[0-9.]+배산|[0-9.]+%)$`,
);
const CATION = /(?:나트륨|칼륨|칼슘|마그네슘)$/;

/**
 * 성분 이름을 비교용으로 다듬는다.
 * "아세트아미노펜 제피세립" → "아세트아미노펜", "암로디핀베실산염(미분화)" → "암로디핀",
 * "아토르바스타틴칼슘삼수화물 과립" → "아토르바스타틴".
 * 탄산칼슘·탄산마그네슘, 염화칼륨·염화나트륨처럼 금속을 떼면 다른 성분이 되는 경우는 그대로 둔다.
 */
export function normalizeIngredient(name: string): string {
  let s = name
    .replace(/\s+/g, '')
    // (미분화)·(10→1) 같은 괄호는 지우고, (Der far)처럼 영문 이름이 든 괄호는 남긴다.
    .replace(/[([][^)\]]*[)\]]/g, (m) => (/[A-Za-z]{2}/.test(m) ? m : ''))
    .replace(/^S-/, '에스');
  for (;;) {
    let next = s.replace(SUFFIX, '');
    if (next === s) {
      const bare = s.replace(CATION, '');
      if (bare.length >= 3 && !/산|화$/.test(bare)) next = bare;
    }
    if (next === s || next.length < 2) return s;
    s = next;
  }
}

type Index = {
  /** 성분 번호 → 비교용 이름 */
  key: string[];
  /** 비교용 이름 → DUR 성분 번호들 */
  durByKey: Map<string, number[]>;
  /** DUR 성분 번호 → 비교용 이름 */
  durKey: string[];
};

let index: Index | undefined;

/**
 * 같은 성분이 염·제형에 따라 다른 번호로 나뉘어 있어서, 이름을 다듬어 한데 모은다.
 * DUR 성분도 이름이 같거나 한 성분짜리 품목에 이어진 것을 같은 묶음에 붙인다.
 * 그래야 "아세트아미노펜 제피세립"만 든 약도 아세트아미노펜의 병용금기와 효능군을 본다.
 */
function getIndex(): Index {
  if (index) return index;
  const key = data.ingredients.map(normalizeIngredient);
  const durKey = data.dur.map(([name]) => normalizeIngredient(name));
  const durByKey = new Map<string, number[]>();
  const add = (k: string, dur: number) => {
    const list = durByKey.get(k) ?? [];
    if (!list.includes(dur)) list.push(dur);
    durByKey.set(k, list);
  };
  // 복합 성분(·)은 이름만으로 잇지 않는다.
  data.dur.forEach(([name], i) => {
    if (!name.includes('·')) add(durKey[i], i);
  });
  for (const [ingr, dur] of Object.values(data.products)) {
    if (ingr.length === 1 && dur.length === 1 && !data.dur[dur[0]][0].includes('·')) add(key[ingr[0]], dur[0]);
  }
  index = { key, durByKey, durKey };
  return index;
}

export const DUR_SOURCE = '식약처 DUR 정보 기준';
/** DUR 데이터 기준일 (YYYY-MM-DD). 모르면 undefined */
export const DUR_UPDATED: string | undefined = data.date;

/**
 * 식약처 효능군 이름 중 영어로만 적혔거나 다듬을 이름의 한글 표시 이름.
 * 원본 이름은 데이터에 그대로 두고 화면에 보여 줄 때만 바꾼다.
 */
const GROUP_LABEL: Record<string, string> = {
  'Beta Blockers': '베타차단제',
  'Alpha Blockers': '알파차단제',
  Vasodilators: '혈관확장제',
  'CCB:Dihydro pyridines': '칼슘채널차단제(디히드로피리딘계)',
  'CCB:non-Dihydro pyridines': '칼슘채널차단제(비디히드로피리딘계)',
  'Thiazide계 및 Thiazide-like 이뇨제': '티아지드계·티아지드 유사 이뇨제',
  'ACE inhibitors': '안지오텐신 전환효소 억제제(ACE 억제제)',
  ARB: '안지오텐신 수용체 차단제(ARB)',
  Barbiturates계: '바르비투르산계',
  'Benzodiazepine receptor agonist': '벤조디아제핀 수용체 작용제',
  '항정신병제 (phenothiazines계)': '항정신병제(페노티아진계)',
  '항정신병제 (butyrophenone계)': '항정신병제(부티로페논계)',
  '항정신병제 (thioxanthene계)': '항정신병제(티오잔텐계)',
  '항정신병제 (diazepines, oxazepines and thiaxepines 계)': '항정신병제(디아제핀·옥사제핀·티아제핀계)',
  '항정신병제 (benzamides계)': '항정신병제(벤즈아미드계)',
  '항정신병제 (benzisoxazole계)': '항정신병제(벤즈이속사졸계)',
  '항불안제 (benzodiazepine계)': '항불안제(벤조디아제핀계)',
  '항불안제 (azaspirodecanedione계)': '항불안제(아자스피로데칸디온계)',
  SSRI: '선택적 세로토닌 재흡수 억제제(SSRI)',
  SNRI: '세로토닌·노르에피네프린 재흡수 억제제(SNRI)',
  'K+ sparing 이뇨제': '칼륨 보존 이뇨제',
  'Xanthine계 기관지확장제': '잔틴계 기관지확장제',
  '정신자극제 (nootropics)': '정신자극제(인지기능 개선제)',
  '도파민성 항파킨슨제 (dopa and dopa 유도체)': '도파민성 항파킨슨제(레보도파류)',
  '도파민성 항파킨슨제 (도파민 작용제)': '도파민성 항파킨슨제(도파민 작용제)',
  // 원본 오타 ("항파키슨제"). 같은 효능군(프라미펙솔·로피니롤과 같은 도파민 작용제)이라 같은 이름으로 보여 준다.
  '도파민성 항파키슨제 (도파민 작용제)': '도파민성 항파킨슨제(도파민 작용제)',
  'Nicotinic acid 계': '니코틴산계',
  'Fibrate 계': '피브레이트계',
};

/**
 * 효능군 이름을 화면용으로 다듬는다. 표에 없으면 한글 이름 뒤의 영어 괄호를 떼고 ("비구아나이드계(Biguanide)" → "비구아나이드계"),
 * 그래도 한글이 없으면 원본 그대로 둔다. "기타"처럼 이름으로 쓸 수 없는 효능군은 빈 문자열.
 */
export function groupLabel(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name || name === '기타') return '';
  const mapped = GROUP_LABEL[name];
  if (mapped) return mapped;
  const bare = name.replace(/\s*\([^()가-힣]*\)$/, '').trim();
  // "치매치료제 (항콜린에스테라제)"처럼 괄호 앞 띄어쓰기는 표 이름과 맞춰 붙인다.
  return /[가-힣]/.test(bare) ? bare.replace(/\s+\(/g, '(') : name;
}

/**
 * 효능군을 견줄 때 쓰는 값. 표시 이름이 같으면 같은 효능군으로 본다 (원본 오타로 둘로 나뉜 "도파민 작용제" 등).
 * 이름으로 쓸 수 없는 효능군("기타")은 번호로 견준다.
 */
let groupKeys: string[] | undefined;
const groupKeyOf = (group: number) => {
  groupKeys ??= data.groups.map((g, i) => groupLabel(g) || `#${i}`);
  return groupKeys[group];
};

/** 확인할 약 하나. 내 약통의 약이나 검색으로 고른 약. */
export type CheckedMed = { pillId?: string; name: string };

export type Finding =
  | { kind: 'taboo'; meds: [CheckedMed, CheckedMed]; ingredients: [string, string]; reason: string }
  | { kind: 'duplicate'; meds: CheckedMed[]; ingredients: string[] }
  /** group: 화면용 효능군 이름 (groupLabel). 이름으로 쓸 수 없으면 빈 문자열 */
  | { kind: 'class'; meds: [CheckedMed, CheckedMed]; group: string };

export type CheckResult = {
  findings: Finding[];
  /** 성분 정보가 있어 서로 비교한 약 */
  known: CheckedMed[];
  /** 성분 정보가 없어 확인하지 못한 약 */
  unknown: CheckedMed[];
};

export function hasIngredientInfo(pillId?: string): boolean {
  return !!pillId && pillId in data.products;
}

/** 약 상세 화면용: 이 약의 주성분 이름 */
export function ingredientsOf(pillId: string): string[] {
  return (data.products[pillId]?.[0] ?? []).map((i) => data.ingredients[i]);
}

/**
 * 약 목록에서 주의할 조합을 찾는다.
 * - 병용금기: 두 약의 DUR 성분이 식약처 병용금기 조합에 있다.
 * - 중복 성분: 두 약 이상에 같은 주성분이 들어 있다.
 * - 효능군 중복: 성분은 달라도 같은 계열(예: 비스테로이드성 소염제)의 약이 둘 이상이다.
 * 같은 약(품목)이 두 번 있으면 한 번만 본다.
 */
export function checkMeds(meds: CheckedMed[]): CheckResult {
  const seen = new Set<string>();
  const { key: ingrKey, durByKey, durKey } = getIndex();
  const known: { med: CheckedMed; ingr: number[]; keys: string[]; dur: number[] }[] = [];
  const unknown: CheckedMed[] = [];
  for (const med of meds) {
    const key = med.pillId ?? med.name;
    if (seen.has(key)) continue;
    seen.add(key);
    const product = med.pillId ? data.products[med.pillId] : undefined;
    if (!product) {
      unknown.push(med);
      continue;
    }
    const keys = [...new Set(product[0].map((x) => ingrKey[x]))];
    const dur = new Set(product[1]);
    keys.forEach((k) => durByKey.get(k)?.forEach((x) => dur.add(x)));
    known.push({ med, ingr: product[0], keys, dur: [...dur] });
  }

  const taboo: Finding[] = [];
  const classes: Finding[] = [];
  for (let i = 0; i < known.length; i++) {
    for (let j = i + 1; j < known.length; j++) {
      const a = known[i];
      const b = known[j];
      const reported = new Set<string>();
      const reportedGroups = new Set<string>();
      for (const da of a.dur) {
        for (const db of b.dur) {
          const key = da < db ? `${da}:${db}` : `${db}:${da}`;
          const reason = pairReason.get(key);
          // 같은 성분이 DUR에 두 번호로 있어도(예: 발프로산·디발프로엑스) 같은 사유는 한 번만 알려 준다.
          if (reason !== undefined && !reported.has(key) && !reported.has(`r${reason}`)) {
            reported.add(key);
            reported.add(`r${reason}`);
            taboo.push({
              kind: 'taboo',
              meds: [a.med, b.med],
              ingredients: [data.dur[da][0], data.dur[db][0]],
              reason: data.reasons[reason],
            });
          }
          const ga = data.dur[da][1];
          const gb = data.dur[db][1];
          const group = ga >= 0 && gb >= 0 ? groupKeyOf(ga) : undefined;
          // 같은 성분끼리는 중복 성분으로 알려 주니 효능군 중복에서는 뺀다.
          if (group && group === groupKeyOf(gb) && durKey[da] !== durKey[db] && !reportedGroups.has(group)) {
            reportedGroups.add(group);
            classes.push({ kind: 'class', meds: [a.med, b.med], group: groupLabel(data.groups[ga]) });
          }
        }
      }
    }
  }

  // 중복 성분: 같은 약들 사이에 겹치는 성분은 한 묶음으로 알려 준다.
  // 염·제형만 다른 성분(암로디핀과 암로디핀베실산염)도 같은 성분으로 본다.
  const holders = new Map<string, { meds: number[]; names: Set<string> }>();
  known.forEach((k, idx) =>
    k.ingr.forEach((x) => {
      const holder = holders.get(ingrKey[x]) ?? { meds: [], names: new Set<string>() };
      if (!holder.meds.includes(idx)) holder.meds.push(idx);
      holder.names.add(data.ingredients[x]);
      holders.set(ingrKey[x], holder);
    }),
  );
  const byMeds = new Map<string, { meds: number[]; ingredients: string[] }>();
  for (const [key, { meds: idxs, names }] of holders) {
    if (idxs.length < 2) continue;
    const medsKey = idxs.join(',');
    const entry = byMeds.get(medsKey) ?? { meds: idxs, ingredients: [] };
    // 이름이 하나뿐이면 그대로, 여러 이름이면 다듬은 이름으로 보여 준다.
    entry.ingredients.push(names.size === 1 ? [...names][0] : key);
    byMeds.set(medsKey, entry);
  }
  const duplicates: Finding[] = [...byMeds.values()].map((d) => ({
    kind: 'duplicate',
    meds: d.meds.map((i) => known[i].med),
    ingredients: d.ingredients,
  }));

  return { findings: [...taboo, ...duplicates, ...classes], known: known.map((k) => k.med), unknown };
}

/** 받침이 있으면 첫째, 없으면 둘째 조사를 붙인다 ("아세트아미노펜이", "카페인이"). 한글이 아니면 받침 없음으로 본다. */
export function josa(word: string, withFinal: string, without: string): string {
  const code = (word.trim().at(-1) ?? '').charCodeAt(0) - 0xac00;
  const hasFinal = code >= 0 && code <= 11171 && code % 28 !== 0;
  return word + (hasFinal ? withFinal : without);
}

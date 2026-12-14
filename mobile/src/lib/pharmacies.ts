import raw from '@/data/pharmacies.json';

/** [이름, 주소, 전화, 위도×1e5, 경도×1e5, 영업시간 8칸(월~일, 공휴일) "HHMMHHMM" 쉼표 구분] */
type Row = [string, string, string, number, number, string];

const data = raw as unknown as { source: string; holidays: string[]; pharmacies: Row[] };

export const PHARMACY_SOURCE = data.source;
export const hasPharmacyData = data.pharmacies.length > 0;

/** 영업 시작·끝(자정부터 분). 끝은 자정을 넘기면 1440보다 크다. */
type Span = { start: number; end: number };

export type Pharmacy = {
  id: number;
  name: string;
  address: string;
  tel: string;
  lat: number;
  lon: number;
  /** 0~6 월~일, 7 공휴일. 쉬는 날은 null */
  hours: (Span | null)[];
};

export type Status = {
  open: boolean;
  /** 영업 중이면 닫는 시각("24:00"까지 포함), 아니면 오늘 여는 시각 ("09:00"). 둘 다 없으면 null */
  time: string | null;
  /** 오늘 22시가 넘어서까지 연다 ('심야' 필터) */
  late: boolean;
  /** 오늘 쉬는 날 */
  rest: boolean;
  /** 지금부터 24시간 넘게 쉬지 않고 연다 ("24시간 영업") */
  allDay: boolean;
  /** 영업시간 정보가 하나도 없다. 쉬는 날과 달리 열었는지 알 수 없다. */
  unknown: boolean;
};

export type Nearby = { pharmacy: Pharmacy; meters: number; status: Status };
/** 약국 필터. 여러 개를 켜면 모두 맞는 약국만 남긴다. */
export type Filter = 'open' | 'late' | 'holiday';

const holidays = new Set(data.holidays);
/** 공휴일 목록이 담고 있는 해 (예: 2026, 2027). 이 밖의 해는 공휴일을 모른다. */
const holidayYears = new Set(data.holidays.map((day) => Number(day.slice(0, 4))));

function minutes(hhmm: string): number {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2, 4));
}

function parseHours(text: string): (Span | null)[] {
  return text.split(',').map((day) => {
    if (day.length !== 8) return null;
    const start = minutes(day.slice(0, 4));
    let end = minutes(day.slice(4));
    if (end <= start) end += 24 * 60; // "2000" ~ "0100" 처럼 적은 경우
    return { start, end };
  });
}

/**
 * 걸 수 있는 첫 번호만 남긴다. "031-8015-5105,7" → "031-8015-5105".
 * "031-000-0000"처럼 자리만 채운 번호나 너무 짧은 값은 빈칸으로. ml/scripts/fetch_pharmacy.py의 clean_tel과 같은 규칙이다.
 */
export function cleanTel(tel: string): string {
  const first = tel.split(/[,~/(]/)[0];
  const groups = first.split(/[^0-9]+/).filter(Boolean);
  // "031-02-371-0052"처럼 지역번호가 두 번 붙었으면 앞의 것을 뺀다 (네 마디 이상일 때만).
  while (groups.length > 3 && groups[0].startsWith('0') && /^0[1-9]/.test(groups[1])) groups.shift();
  const digits = groups.join('');
  if (digits.length < 7 || digits.length > 12) return '';
  // 지역번호(02, 0xx) 뒤가 모두 0이거나, "052-000-0001"처럼 가운데 마디가 모두 0이면 자리표시 번호다.
  const rest = digits.startsWith('02') ? digits.slice(2) : digits.startsWith('0') ? digits.slice(3) : digits;
  if (/^0*$/.test(rest) || (groups.length >= 3 && /^0+$/.test(groups[1]))) return '';
  return groups.join('-');
}

/** 영업시간 칸이 찬 수. 같은 약국이 두 줄일 때 정보가 더 많은 줄을 고른다. */
function filledDays(hours: string): number {
  return hours.split(',').filter((day) => day.length === 8).length;
}

let cache: Pharmacy[] | null = null;

function all(): Pharmacy[] {
  if (cache) return cache;
  // 예전 데이터에는 이름과 주소가 같은 약국이 두 줄씩 있다. 영업시간이 더 찬 줄 하나로 합친다.
  const byKey = new Map<string, { row: Row; tel: string }>();
  for (const row of data.pharmacies) {
    const key = `${row[0]}\n${row[1]}`;
    const tel = cleanTel(row[2]);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { row, tel });
      continue;
    }
    const better =
      filledDays(row[5]) > filledDays(prev.row[5]) ||
      (filledDays(row[5]) === filledDays(prev.row[5]) && !prev.tel && !!tel);
    // 고른 줄에 전화가 없으면 다른 줄의 전화를 쓴다.
    if (better) byKey.set(key, { row, tel: tel || prev.tel });
    else if (!prev.tel && tel) prev.tel = tel;
  }
  cache = [...byKey.values()].map(({ row: [name, address, , lat, lon, hours], tel }, id) => ({
    id,
    name,
    address,
    tel,
    lat: lat / 1e5,
    lon: lon / 1e5,
    hours: parseHours(hours),
  }));
  return cache;
}

function dayKey(date: Date): string {
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

/** 그날 쓸 영업시간 칸: 공휴일이면 7, 아니면 월(0)~일(6) */
function slotOf(date: Date): number {
  if (holidays.has(dayKey(date))) return 7;
  return (date.getDay() + 6) % 7;
}

function clock(total: number): string {
  const m = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** 닫는 시각. 자정에 닫으면 "00:00"이 아니라 "24:00"으로 적어 이미 닫은 것처럼 읽히지 않게 한다. */
function closingClock(total: number): string {
  return total > 0 && total % 1440 === 0 ? '24:00' : clock(total);
}

/** 한 시각의 상태 계산에 쓰는 값. 약국마다 날짜 계산을 되풀이하지 않게 한 번만 만든다. */
type Moment = {
  /** 오늘 자정부터 분 */
  t: number;
  /** 어제·오늘·내일·모레의 영업시간 칸 */
  slots: [number, number, number, number];
};

function momentOf(now: Date): Moment {
  const day = (offset: number) => slotOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  return { t: now.getHours() * 60 + now.getMinutes(), slots: [day(-1), day(0), day(1), day(2)] };
}

const UNKNOWN: Status = { open: false, time: null, late: false, rest: false, allDay: false, unknown: true };

function statusIn(pharmacy: Pharmacy, { t, slots }: Moment): Status {
  if (pharmacy.hours.every((day) => !day)) return UNKNOWN;
  /** offset일 뒤(-1 어제 ~ 2 모레)의 영업시간을 오늘 자정 기준 분으로 */
  const span = (offset: number): Span | null => {
    const day = pharmacy.hours[slots[offset + 1]];
    return day ? { start: day.start + offset * 1440, end: day.end + offset * 1440 } : null;
  };
  const today = span(0);
  const yesterday = span(-1);
  const late = !!today && today.end > 22 * 60;

  // 어제 자정을 넘겨 이어지는 영업이 먼저, 그다음 오늘 영업
  const fromYesterday = !!yesterday && t < yesterday.end;
  const current = fromYesterday ? yesterday : today && t >= today.start && t < today.end ? today : null;
  if (current) {
    // 다음 날 영업이 닫기 전에 시작하면 이어서 연다 ("00002400"이 며칠 이어지면 24시간 영업).
    let end = current.end;
    for (let offset = fromYesterday ? 0 : 1; offset <= 2; offset++) {
      const next = span(offset);
      if (!next || next.start > end) break;
      end = Math.max(end, next.end);
    }
    return {
      open: true,
      time: closingClock(end),
      late: late || fromYesterday,
      rest: false,
      allDay: end - t >= 1440,
      unknown: false,
    };
  }
  const closed = { open: false, late, allDay: false, unknown: false };
  if (!today) return { ...closed, time: null, rest: true };
  if (t < today.start) return { ...closed, time: clock(today.start), rest: false };
  return { ...closed, time: null, rest: false };
}

export function statusAt(pharmacy: Pharmacy, now: Date): Status {
  return statusIn(pharmacy, momentOf(now));
}

/**
 * 앱에 담긴 공휴일 목록이 이 날짜의 해를 담고 있는지.
 * false면 설날 같은 공휴일도 평일로 계산하게 되므로, 공휴일 영업은 약국에 확인하라고 안내한다.
 */
export function holidaysCoverDate(date: Date): boolean {
  return holidayYears.has(date.getFullYear());
}

/**
 * 휴일 필터. 오늘이 공휴일이나 일요일이면 오늘 영업시간이 있는 약국만 (상태 표시와 같은 칸을 본다:
 * 일요일만 여는 약국은 공휴일에 쉬고, 공휴일만 여는 약국은 보통 일요일에 쉰다).
 * 평일에는 일요일이나 공휴일에 여는 약국.
 */
function opensOnHolidays(pharmacy: Pharmacy, { slots }: Moment): boolean {
  const slot = slots[1];
  if (slot === 7 || slot === 6) return !!pharmacy.hours[slot];
  return !!pharmacy.hours[6] || !!pharmacy.hours[7];
}

/** 켠 필터에 모두 맞으면 상태를, 아니면 null */
function matching(pharmacy: Pharmacy, moment: Moment, filters: Filter[]): Status | null {
  const status = statusIn(pharmacy, moment);
  if (filters.includes('open') && !status.open) return null;
  if (filters.includes('late') && !status.late) return null;
  if (filters.includes('holiday') && !opensOnHolidays(pharmacy, moment)) return null;
  return status;
}

/** 두 좌표 사이 거리(m) */
export function distance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.asin(Math.sqrt(a));
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)}m`;
  return `${(meters / 1000).toFixed(meters < 10_000 ? 1 : 0)}km`;
}

/** 가까운 순으로 켠 필터에 모두 맞는 약국을 limit곳까지. radius(m) 밖은 뺀다. 필터가 없으면 전부. */
export function nearby(
  lat: number,
  lon: number,
  now: Date,
  { filters = [], limit = 30, radius = 5000 }: { filters?: Filter[]; limit?: number; radius?: number } = {},
): Nearby[] {
  // 위경도 차이로 먼저 거른 뒤 정확한 거리를 잰다 (위도 1도 ≈ 111km).
  const dLat = radius / 111_000;
  const dLon = radius / (111_000 * Math.cos((lat * Math.PI) / 180));
  const moment = momentOf(now);
  const found: Nearby[] = [];
  for (const pharmacy of all()) {
    if (Math.abs(pharmacy.lat - lat) > dLat || Math.abs(pharmacy.lon - lon) > dLon) continue;
    const meters = distance(lat, lon, pharmacy.lat, pharmacy.lon);
    if (meters > radius) continue;
    const status = matching(pharmacy, moment, filters);
    if (status) found.push({ pharmacy, meters, status });
  }
  return found.sort((a, b) => a.meters - b.meters).slice(0, limit);
}

/** 가장 가까운 약국이 이보다 멀면 약국 정보가 없는 곳(한국 밖)으로 본다. 연평도·가거도 같은 섬(약 75km)까지 안쪽으로 든다. */
export const COVERAGE_RADIUS = 80_000;

/**
 * 켠 필터에 모두 맞는 가장 가까운 약국 limit곳. COVERAGE_RADIUS(80km) 안에서만 찾는다.
 * 5km 안이 비었을 때 넓혀 보여 줄 때 쓴다.
 */
export function closest(
  lat: number,
  lon: number,
  now: Date,
  { filters = [], limit = 10 }: { filters?: Filter[]; limit?: number } = {},
): Nearby[] {
  const dLat = COVERAGE_RADIUS / 111_000;
  const dLon = COVERAGE_RADIUS / (111_000 * Math.cos((lat * Math.PI) / 180));
  const moment = momentOf(now);
  const found: Nearby[] = [];
  for (const pharmacy of all()) {
    if (Math.abs(pharmacy.lat - lat) > dLat || Math.abs(pharmacy.lon - lon) > dLon) continue;
    const meters = distance(lat, lon, pharmacy.lat, pharmacy.lon);
    if (meters > COVERAGE_RADIUS) continue;
    // 이미 limit곳을 찾았으면 그보다 먼 약국은 영업 여부를 보지 않는다.
    if (found.length >= limit && meters >= found[found.length - 1].meters) continue;
    const status = matching(pharmacy, moment, filters);
    if (!status) continue;
    found.push({ pharmacy, meters, status });
    found.sort((a, b) => a.meters - b.meters);
    if (found.length > limit) found.pop();
  }
  return found;
}

/** 이 위치 근처(COVERAGE_RADIUS 안)에 약국 정보가 하나라도 있는지. 한국 밖이면 false. */
export function isCovered(lat: number, lon: number): boolean {
  // 쓰시마(일본) 북쪽은 부산에서 60km 안이라 반경만으로는 못 가른다. 이 네모 안에는 한국 땅이 없다.
  if (lat > 34 && lat < 34.8 && lon > 129.1 && lon < 129.6) return false;
  return all().some((p) => distance(lat, lon, p.lat, p.lon) <= COVERAGE_RADIUS);
}

/** "350m · 22:00까지" / "350m · 24시간 영업" / "1.1km · 09:00에 열어요" / "1.1km · 오늘 쉬어요" */
export function describe({ meters, status }: Nearby): string {
  let when = '오늘 영업 끝';
  if (status.unknown) when = '영업시간 정보 없음';
  else if (status.allDay) when = '24시간 영업';
  else if (status.open) when = `${status.time}까지`;
  else if (status.rest) when = '오늘 쉬어요';
  else if (status.time) when = `${status.time}에 열어요`;
  return `${formatDistance(meters)} · ${when}`;
}

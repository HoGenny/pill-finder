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
  /** 영업 중이면 닫는 시각, 아니면 오늘 여는 시각 ("09:00"). 둘 다 없으면 null */
  time: string | null;
  /** 오늘 22시가 넘어서까지 연다 */
  late: boolean;
  /** 오늘 쉬는 날 */
  rest: boolean;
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

let cache: Pharmacy[] | null = null;

function all(): Pharmacy[] {
  cache ??= data.pharmacies.map(([name, address, tel, lat, lon, hours], id) => ({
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

export function statusAt(pharmacy: Pharmacy, now: Date): Status {
  const t = now.getHours() * 60 + now.getMinutes();
  const today = pharmacy.hours[slotOf(now)];
  const yesterday = pharmacy.hours[slotOf(new Date(now.getTime() - 86_400_000))];
  const late = !!today && today.end > 22 * 60;

  if (yesterday && yesterday.end > 1440 && t < yesterday.end - 1440) {
    return { open: true, time: clock(yesterday.end), late: true, rest: false };
  }
  if (!today) return { open: false, time: null, late, rest: true };
  if (t >= today.start && t < today.end) return { open: true, time: clock(today.end), late, rest: false };
  if (t < today.start) return { open: false, time: clock(today.start), late, rest: false };
  return { open: false, time: null, late, rest: false };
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
function opensOnHolidays(pharmacy: Pharmacy, now: Date): boolean {
  const slot = slotOf(now);
  if (slot === 7 || slot === 6) return !!pharmacy.hours[slot];
  return !!pharmacy.hours[6] || !!pharmacy.hours[7];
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
  const found: Nearby[] = [];
  for (const pharmacy of all()) {
    if (Math.abs(pharmacy.lat - lat) > dLat || Math.abs(pharmacy.lon - lon) > dLon) continue;
    const meters = distance(lat, lon, pharmacy.lat, pharmacy.lon);
    if (meters > radius) continue;
    const status = statusAt(pharmacy, now);
    if (filters.includes('open') && !status.open) continue;
    if (filters.includes('late') && !status.late) continue;
    if (filters.includes('holiday') && !opensOnHolidays(pharmacy, now)) continue;
    found.push({ pharmacy, meters, status });
  }
  return found.sort((a, b) => a.meters - b.meters).slice(0, limit);
}

/** 가장 가까운 약국이 이보다 멀면 약국 정보가 없는 곳(한국 밖)으로 본다. 연평도·가거도 같은 섬(약 75km)까지 안쪽으로 든다. */
export const COVERAGE_RADIUS = 80_000;

/** 거리와 상관없이 가장 가까운 약국 limit곳 (필터 없음). 반경 안이 비었을 때 넓혀 보여 줄 때 쓴다. */
export function closest(lat: number, lon: number, now: Date, limit = 10): Nearby[] {
  const found: { pharmacy: Pharmacy; meters: number }[] = [];
  for (const pharmacy of all()) {
    const meters = distance(lat, lon, pharmacy.lat, pharmacy.lon);
    if (found.length < limit || meters < found[found.length - 1].meters) {
      found.push({ pharmacy, meters });
      found.sort((a, b) => a.meters - b.meters);
      if (found.length > limit) found.pop();
    }
  }
  return found.map(({ pharmacy, meters }) => ({ pharmacy, meters, status: statusAt(pharmacy, now) }));
}

/** 이 위치 근처(COVERAGE_RADIUS 안)에 약국 정보가 하나라도 있는지. 한국 밖이면 false. */
export function isCovered(lat: number, lon: number): boolean {
  // 쓰시마(일본) 북쪽은 부산에서 60km 안이라 반경만으로는 못 가른다. 이 네모 안에는 한국 땅이 없다.
  if (lat > 34 && lat < 34.8 && lon > 129.1 && lon < 129.6) return false;
  return all().some((p) => distance(lat, lon, p.lat, p.lon) <= COVERAGE_RADIUS);
}

/** "350m · 22:00까지" / "1.1km · 09:00에 열어요" / "1.1km · 오늘 쉬어요" */
export function describe({ meters, status }: Nearby): string {
  let when = '오늘 영업 끝';
  if (status.open) when = `${status.time}까지`;
  else if (status.rest) when = '오늘 쉬어요';
  else if (status.time) when = `${status.time}에 열어요`;
  return `${formatDistance(meters)} · ${when}`;
}

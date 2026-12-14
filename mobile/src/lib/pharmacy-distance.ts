import { describe, formatDistance, type Nearby } from '@/lib/pharmacies';

/** '정확한 위치'가 꺼져 있을 때의 거리. 위치가 몇 km까지 어긋날 수 있어 km 단위로만, '약'을 붙여 말한다. */
export function formatApproxDistance(meters: number): string {
  return `약 ${Math.max(1, Math.round(meters / 1000))}km`;
}

/** describe()와 같되, 대략적인 위치면 앞의 거리를 "약 2km"처럼 바꾼다. */
export function describeNearby(item: Nearby, approximate: boolean): string {
  const text = describe(item);
  if (!approximate) return text;
  const exact = formatDistance(item.meters);
  return text.startsWith(exact) ? formatApproxDistance(item.meters) + text.slice(exact.length) : text;
}

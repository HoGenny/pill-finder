import { Image } from 'expo-image';

/**
 * 식약처 제품 사진을 한 줄로 세워 받는다.
 *
 * 식약처 사진 서버는 한꺼번에 많이 요청하면(초당 20장쯤 넘게) 429 Too Many Requests로 막고 최대 1분쯤 풀어 주지 않는다.
 * 조건 검색 목록은 사진 50장을 한 번에 요청해서 많은 사진이 빈칸으로 남았다. 그래서 동시에 몇 장만,
 * 너무 빠르지 않게 받아 디스크 캐시에 넣고, 실패하면 줄 전체를 잠시 멈췄다가 다시 받는다.
 * 화면은 받은 뒤에 캐시에서 바로 그린다.
 */

const CONCURRENCY = 4;
const MIN_GAP_MS = 120; // 초당 8장 남짓
const RETRY_DELAYS_MS = [3_000, 10_000, 30_000, 60_000]; // 다 실패하면 포기 (화면을 다시 열면 또 시도)

type Job = { uri: string; attempt: number; waiters: Set<(ok: boolean) => void> };

const queue: Job[] = [];
const jobs = new Map<string, Job>(); // 줄에 있거나 받는 중인 사진
let running = 0;
let lastStart = 0;
let pausedUntil = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function schedule(delay: number) {
  if (timer) return;
  timer = setTimeout(
    () => {
      timer = null;
      pump();
    },
    Math.max(0, delay),
  );
}

function pump() {
  while (running < CONCURRENCY && queue.length > 0) {
    const now = Date.now();
    const wait = Math.max(pausedUntil - now, lastStart + MIN_GAP_MS - now);
    if (wait > 0) return schedule(wait);
    const job = queue.shift()!;
    if (job.waiters.size === 0) {
      jobs.delete(job.uri); // 기다리던 화면이 모두 사라졌다
      continue;
    }
    lastStart = now;
    running++;
    Image.prefetch(job.uri, 'disk')
      .catch(() => false)
      .then((ok) => {
        running--;
        if (ok) {
          finish(job, true);
        } else if (job.attempt < RETRY_DELAYS_MS.length) {
          // 대개 서버가 막은 것이라 이 사진만이 아니라 줄 전체를 쉬게 한다
          pausedUntil = Math.max(pausedUntil, Date.now() + RETRY_DELAYS_MS[job.attempt]);
          job.attempt++;
          queue.push(job);
        } else {
          finish(job, false);
        }
        pump();
      });
  }
}

function finish(job: Job, ok: boolean) {
  jobs.delete(job.uri);
  job.waiters.forEach((done) => done(ok));
}

/**
 * 사진을 디스크 캐시에 받아 두고 결과를 알린다. 이미 받아 둔 사진이면 바로 true.
 * 돌려준 함수를 부르면 기다림을 그만둔다 (아직 받기 전이면 그 사진은 받지 않는다).
 */
export function loadImage(uri: string, done: (ok: boolean) => void): () => void {
  let active = true;
  const waiter = (ok: boolean) => {
    if (active) done(ok);
  };
  let job: Job | undefined;

  Image.getCachePathAsync(uri)
    .catch(() => null)
    .then((path) => {
      if (!active) return;
      if (path) return done(true);
      job = jobs.get(uri);
      if (!job) {
        job = { uri, attempt: 0, waiters: new Set() };
        jobs.set(uri, job);
        queue.push(job);
      }
      job.waiters.add(waiter);
      pump();
    });

  return () => {
    active = false;
    job?.waiters.delete(waiter);
  };
}

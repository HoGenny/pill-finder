import { Image } from 'expo-image';

/**
 * 식약처 제품 사진을 한 줄로 세워 받는다.
 *
 * 식약처 사진 서버는 한꺼번에 많이 요청하면(초당 20장쯤 넘게) 429 Too Many Requests로 막고 최대 1분쯤 풀어 주지 않는다.
 * 조건 검색 목록은 사진 50장을 한 번에 요청해서 많은 사진이 빈칸으로 남았다. 그래서 동시에 몇 장만,
 * 너무 빠르지 않게 받아 디스크 캐시에 넣는다. 화면은 받은 뒤에 캐시에서 바로 그린다.
 *
 * - 사진 하나만 실패하면(주소가 없어진 사진 등) 그 사진만 혼자 쉬었다가 다시 받고, 몇 번 실패하면 포기한다.
 *   다른 사진은 기다리지 않는다.
 * - 서로 다른 사진이 성공 없이 잇달아 실패하면 서버가 막은 것으로 보고 줄 전체를 잠시 쉰다.
 * - 나중에 연 화면의 사진을 먼저 받는다 (목록 사진이 남아 있어도 상세 화면 사진이 먼저).
 *   한 화면이 한꺼번에 요청한 사진끼리는 요청한 순서대로 받는다.
 */

const CONCURRENCY = 4;
const MIN_GAP_MS = 120; // 초당 8장 남짓
const RETRY_DELAYS_MS = [3_000, 10_000, 30_000, 60_000]; // 사진 하나의 재시도 간격. 다 실패하면 포기 (화면을 다시 열면 또 시도)
const BLOCKED_URLS = 3; // 서로 다른 사진이 이만큼 성공 없이 잇달아 실패하면 서버가 막은 것으로 본다
const BLOCKED_WINDOW_MS = 10_000; // 그 실패들이 이 시간 안에 있어야 한다
const PAUSE_MS = [3_000, 10_000, 30_000, 60_000]; // 막혔을 때 줄 전체를 쉬는 시간. 성공하면 처음부터
const BATCH_GAP_MS = 100; // 이보다 가깝게 들어온 요청은 같은 화면이 한꺼번에 낸 것으로 본다

type Job = {
  uri: string;
  attempt: number;
  waiters: Set<(ok: boolean) => void>;
  /** 클수록 먼저 받는다. 다시 받는 사진은 0 */
  batch: number;
};

const queue: Job[] = []; // batch가 큰 것부터, 같은 batch 안에서는 들어온 순서대로
const jobs = new Map<string, Job>(); // 줄에 있거나, 받는 중이거나, 혼자 쉬는 중인 사진
let running = 0;
let lastStart = 0;
let pausedUntil = 0;
let pauseLevel = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let batch = 0;
let lastRequest = 0;
const failStreak = new Map<string, number>(); // 마지막 성공 뒤 처음 받다가 실패한 사진과 그 시각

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

/** 새 요청은 앞쪽에 넣는다. 다만 같은 화면이 함께 낸 요청끼리는 순서를 지킨다. */
function enqueue(job: Job) {
  const now = Date.now();
  if (now - lastRequest > BATCH_GAP_MS) batch++;
  lastRequest = now;
  job.batch = batch;
  const at = queue.findIndex((other) => other.batch < job.batch);
  queue.splice(at < 0 ? queue.length : at, 0, job);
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
          failStreak.clear();
          pauseLevel = 0;
          finish(job, true);
        } else {
          failed(job);
        }
        pump();
      });
  }
}

function failed(job: Job) {
  const now = Date.now();
  failStreak.forEach((at, uri) => {
    if (now - at > BLOCKED_WINDOW_MS) failStreak.delete(uri);
  });
  // 처음 받는 사진의 실패만 센다. 다시 받는 사진은 대개 죽은 사진이라, 죽은 사진 몇 장의 재시도가
  // 우연히 겹쳐도 줄 전체를 쉬게 하지 않는다 (서버가 막았으면 처음 받는 사진도 실패하므로 그걸로 안다).
  if (job.attempt === 0) failStreak.set(job.uri, now);
  if (failStreak.size >= BLOCKED_URLS && now >= pausedUntil) {
    // 여러 사진이 잇달아 막혔다: 서버가 막은 것이라 줄 전체를 쉬게 한다
    pausedUntil = now + PAUSE_MS[Math.min(pauseLevel, PAUSE_MS.length - 1)];
    pauseLevel++;
    failStreak.clear();
  }

  if (job.attempt >= RETRY_DELAYS_MS.length) return finish(job, false); // 포기: 화면은 알약 그림을 그대로 둔다
  // 이 사진만 혼자 쉬었다가 줄 맨 뒤로 다시 들어간다
  const delay = RETRY_DELAYS_MS[job.attempt];
  job.attempt++;
  setTimeout(() => {
    if (job.waiters.size === 0) {
      jobs.delete(job.uri);
      return;
    }
    job.batch = 0;
    queue.push(job);
    pump();
  }, delay);
}

function finish(job: Job, ok: boolean) {
  jobs.delete(job.uri);
  job.waiters.forEach((done) => done(ok));
}

/**
 * 사진을 디스크 캐시에 받아 두고 결과를 알린다. 이미 받아 둔 사진이면 바로 true.
 * 몇 번 해도 받지 못하면 false.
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
        job = { uri, attempt: 0, waiters: new Set(), batch: 0 };
        jobs.set(uri, job);
        enqueue(job);
      } else {
        // 줄에서 기다리던 사진을 다른 화면이 또 찾으면 새 요청처럼 앞으로 당긴다
        const at = queue.indexOf(job);
        if (at >= 0) {
          queue.splice(at, 1);
          enqueue(job);
        }
      }
      job.waiters.add(waiter);
      pump();
    });

  return () => {
    active = false;
    job?.waiters.delete(waiter);
  };
}

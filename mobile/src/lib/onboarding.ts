import { createStore } from '@/lib/store';

/** 첫 실행 소개 화면을 이미 봤는지. 이 기기에만 저장한다 (계정 동기화 대상 아님). */
const store = createStore('onboarding.v1', { seen: false });

export const onboarding = {
  ready: store.ready,
  seen: () => store.get().seen,
  finish: () => store.set(() => ({ seen: true })),
};

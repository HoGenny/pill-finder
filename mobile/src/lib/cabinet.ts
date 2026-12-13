import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import type { FoundMed } from '@/lib/bag-parser';

/** 내 약통의 약 한 가지. pillId가 있으면 식약처 데이터의 약과 이어진다. */
export type Med = Omit<FoundMed, 'pillId'> & { id: string; pillId?: string };

/** 한 번에 등록한 약 묶음. 약봉투 하나가 묶음 하나다. */
export type MedGroup = {
  id: string;
  createdAt: string;
  source: 'bag' | 'manual';
  meds: Med[];
};

const KEY = 'cabinet.v1';

let groups: MedGroup[] = [];
let loaded = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

async function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) groups = JSON.parse(raw);
  } catch {
    groups = [];
  }
  emit();
}

async function save(next: MedGroup[]) {
  groups = next;
  emit();
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  load();
  return () => listeners.delete(listener);
}

/** 내 약통 목록. 처음 부를 때 기기 저장소에서 읽어 온다. 새로 등록한 것이 먼저 온다. */
export function useCabinet(): MedGroup[] {
  return useSyncExternalStore(subscribe, () => groups);
}

export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function addGroup(meds: Med[], source: MedGroup['source']) {
  return save([{ id: newId(), createdAt: new Date().toISOString(), source, meds }, ...groups]);
}

export function removeGroup(id: string) {
  return save(groups.filter((g) => g.id !== id));
}

/** 묶음 제목: "12월 13일 처방 · 3일분" */
export function groupTitle(group: MedGroup): string {
  const date = new Date(group.createdAt);
  const day = `${date.getMonth() + 1}월 ${date.getDate()}일`;
  const days = group.meds.find((m) => m.days)?.days;
  const label = group.source === 'bag' ? `${day} 약봉투` : `${day} 등록`;
  return days ? `${label} · ${days}일분` : label;
}

/** 화면에 보일 이름: 괄호 속 성분명은 뺀다. */
export function shortName(name: string): string {
  return name.replace(/\(.*?\)/g, '').trim();
}

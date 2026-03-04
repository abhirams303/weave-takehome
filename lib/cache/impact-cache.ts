import type { ImpactApiPayload } from "@/lib/impact/types";

interface ImpactCacheStore {
  payload: ImpactApiPayload | null;
  updatedAt: number | null;
}

declare global {
  var __impactCacheStore: ImpactCacheStore | undefined;
}

function getStore(): ImpactCacheStore {
  if (!globalThis.__impactCacheStore) {
    globalThis.__impactCacheStore = {
      payload: null,
      updatedAt: null,
    };
  }
  return globalThis.__impactCacheStore;
}

export function getImpactCache(): ImpactCacheStore {
  return getStore();
}

export function setImpactCache(payload: ImpactApiPayload): void {
  const store = getStore();
  store.payload = payload;
  store.updatedAt = Date.now();
}

export function isCacheFresh(ttlMs: number): boolean {
  const store = getStore();
  if (!store.payload || !store.updatedAt) {
    return false;
  }
  return Date.now() - store.updatedAt < ttlMs;
}

import { ProviderKvStore } from "../types";

interface CacheEntry<T> {
  value: T;
  ts: number;
}

const memCache = new Map<string, CacheEntry<any>>();
const inflight = new Map<string, Promise<any>>();

const MAX_MEM_ENTRIES = 400;

function trimMemCache(): void {
  if (memCache.size <= MAX_MEM_ENTRIES) return;
  const keys = Array.from(memCache.keys());
  const drop = memCache.size - MAX_MEM_ENTRIES;
  for (let i = 0; i < drop; i++) {
    memCache.delete(keys[i]);
  }
}

export function getMemCache<T>(key: string, ttlMs: number): T | undefined {
  const entry = memCache.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.ts >= ttlMs) {
    memCache.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function setMemCache<T>(key: string, value: T): void {
  memCache.set(key, { value, ts: Date.now() });
  trimMemCache();
}

export function deleteMemCache(key: string): void {
  memCache.delete(key);
}

/**
 * Singleflight + memory TTL + optional persistent kvStore TTL loader.
 * Concurrent calls for the same key share ONE underlying network request.
 */
export async function cachedSingleflight<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  options?: {
    kvStore?: ProviderKvStore;
    persist?: boolean;
    force?: boolean;
    shouldCache?: (val: T) => boolean;
  }
): Promise<T> {
  const force = Boolean(options?.force);
  const kvStore = options?.kvStore;
  const persist = Boolean(options?.persist && kvStore);
  const shouldCache = options?.shouldCache ?? ((v: any) => v !== null && v !== undefined);

  if (!force) {
    const hit = getMemCache<T>(key, ttlMs);
    if (hit !== undefined) return hit;

    const pending = inflight.get(key);
    if (pending) return pending as Promise<T>;
  }

  const task = (async () => {
    if (!force && persist && kvStore) {
      try {
        const stored = await kvStore.get<CacheEntry<T>>(key);
        if (stored && stored.value !== undefined && Date.now() - stored.ts < ttlMs) {
          setMemCache(key, stored.value);
          return stored.value;
        }
      } catch {}
    }

    const val = await loader();
    if (shouldCache(val)) {
      setMemCache(key, val);
      if (persist && kvStore) {
        try {
          await kvStore.set(key, { value: val, ts: Date.now() });
        } catch {}
      }
    }
    return val;
  })();

  inflight.set(key, task);
  try {
    return await task;
  } finally {
    if (inflight.get(key) === task) {
      inflight.delete(key);
    }
  }
}

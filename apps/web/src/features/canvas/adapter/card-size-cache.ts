const STORAGE_KEY = "weave.card-sizes.v1";
const MAX_ENTRIES = 400;
const MIN_SAVED_HEIGHT = 40;
const MAX_SAVED_HEIGHT = 4000;
const PERSIST_DELAY_MS = 400;

let cache = loadCache();
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function loadCache(): Map<string, number> {
  const loaded = new Map<string, number>();
  if (typeof window === "undefined") return loaded;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return loaded;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return loaded;
    }
    for (const [key, value] of Object.entries(parsed)) {
      if (
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= MIN_SAVED_HEIGHT &&
        value <= MAX_SAVED_HEIGHT
      ) {
        loaded.set(key, value);
      }
    }
  } catch {
    // Measurements are an approximation cache; ignore unavailable storage.
  }
  return loaded;
}

function persistCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(Object.fromEntries(cache)),
    );
  } catch {
    // Best-effort cache; storage can be full or unavailable.
  }
}

function schedulePersist(): void {
  if (typeof window === "undefined" || persistTimer !== null) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistCache();
  }, PERSIST_DELAY_MS);
}

function cacheKey(
  objectId: string,
  objectRevision: string,
  width: number,
): string {
  return `${objectId}|${objectRevision}|${Math.round(width)}`;
}

/** Last DOM-measured auto-card height for this object revision and width. */
export function cachedCardHeight(
  objectId: string,
  objectRevision: string,
  width: number,
): number | undefined {
  if (!Number.isFinite(width) || width <= 0) return undefined;
  return cache.get(cacheKey(objectId, objectRevision, width));
}

/**
 * Remember a measured card height so offscreen/culled cards can start with a
 * realistic initialHeight across snapshots and reloads. Bounded LRU-ish map.
 */
export function rememberCardHeight(
  objectId: string,
  objectRevision: string,
  width: number,
  height: number,
): void {
  if (
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isFinite(height) ||
    height < MIN_SAVED_HEIGHT ||
    height > MAX_SAVED_HEIGHT
  ) {
    return;
  }
  const key = cacheKey(objectId, objectRevision, width);
  const rounded = Math.round(height);
  if (cache.get(key) === rounded) return;
  cache.delete(key);
  cache.set(key, rounded);
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  schedulePersist();
}

export function resetCardSizeCacheForTests(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  cache = new Map();
}

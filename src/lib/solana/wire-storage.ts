import {
  aliasBagKeyForWires,
  clearStoredAliases,
  pruneStoredAliasesToBagKeys,
  wireAliasBagKey,
} from './alias-storage'

/**
 * Soft cap for remembered sessions (single txs or continuation bundles).
 * Wire blobs are small; 32 (2^5) is plenty of history without meaningful quota pressure.
 */
export const MAX_WIRE_CACHE = 32

const LEGACY_KEY = 'ifx.run.wire'
const DRAFT_KEY = 'ifx.run.wireDraft'
const CACHE_KEY = 'ifx.run.wireCache'

export type WireCacheEntry = {
  id: string
  /** Ordered wires / ingresses for a single tx or continuation bundle. */
  wires: string[]
  touchedAt: number
}

type WireCacheBag = {
  activeId: string | null
  entries: WireCacheEntry[]
}

function emptyBag(): WireCacheBag {
  return { activeId: null, entries: [] }
}

function normalizeWires(wires: readonly string[]): string[] {
  const next = wires.map((w) => (typeof w === 'string' ? w : '')).map((w) => w)
  while (next.length > 1 && !next[next.length - 1]!.trim()) {
    next.pop()
  }
  const filled = next.map((w) => w.trim()).filter(Boolean)
  return filled
}

function parseDraft(raw: string | null): string[] {
  if (raw == null) return []
  const trimmed = raw.trim()
  if (!trimmed) return []
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (Array.isArray(parsed)) {
        return normalizeWires(
          parsed.filter((x): x is string => typeof x === 'string'),
        )
      }
    } catch {
      /* fall through — treat as single wire */
    }
  }
  return normalizeWires([trimmed])
}

function serializeDraft(wires: readonly string[]): string {
  const normalized = normalizeWires(wires)
  if (normalized.length === 0) return ''
  if (normalized.length === 1) return normalized[0]!
  return JSON.stringify(normalized)
}

function coerceEntry(raw: unknown): WireCacheEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.id !== 'string' || typeof obj.touchedAt !== 'number') {
    return null
  }
  if (Array.isArray(obj.wires)) {
    const wires = normalizeWires(
      obj.wires.filter((x): x is string => typeof x === 'string'),
    )
    if (wires.length === 0) return null
    return { id: obj.id, wires, touchedAt: obj.touchedAt }
  }
  // Legacy single-wire entries.
  if (typeof obj.wire === 'string' && obj.wire.trim()) {
    return {
      id: obj.id,
      wires: [obj.wire.trim()],
      touchedAt: obj.touchedAt,
    }
  }
  return null
}

function readBag(): WireCacheBag {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>
        const entries = Array.isArray(obj.entries)
          ? obj.entries
              .map(coerceEntry)
              .filter((e): e is WireCacheEntry => e != null)
          : []
        const activeId =
          typeof obj.activeId === 'string' || obj.activeId === null
            ? (obj.activeId as string | null)
            : null
        return { activeId, entries }
      }
    }

    // Migrate legacy single-wire key once into draft + cache.
    const legacy = localStorage.getItem(LEGACY_KEY)
    if (legacy?.trim()) {
      const wire = legacy.trim()
      try {
        localStorage.setItem(DRAFT_KEY, wire)
      } catch {
        /* ignore */
      }
      const id = wireAliasBagKey(wire)
      const bag: WireCacheBag =
        id === 'raw:'
          ? emptyBag()
          : {
              activeId: id,
              entries: [{ id, wires: [wire], touchedAt: Date.now() }],
            }
      writeBag(bag)
      localStorage.removeItem(LEGACY_KEY)
      return bag
    }
  } catch {
    /* ignore */
  }
  return emptyBag()
}

function writeBag(bag: WireCacheBag): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(bag))
  } catch {
    /* quota / private mode */
  }
}

function sortByTouched(entries: WireCacheEntry[]): WireCacheEntry[] {
  return [...entries].sort((a, b) => b.touchedAt - a.touchedAt)
}

function enforceLimit(bag: WireCacheBag): WireCacheBag {
  let entries = sortByTouched(bag.entries)
  const evicted: WireCacheEntry[] = []
  while (entries.length > MAX_WIRE_CACHE) {
    const old = entries.pop()
    if (old) evicted.push(old)
  }
  for (const e of evicted) {
    clearStoredAliases(e.id)
    // Legacy: aliases may still be keyed by a single-wire paste.
    if (e.wires.length === 1) clearStoredAliases(e.wires[0]!)
  }
  const ids = new Set(entries.map((e) => e.id))
  pruneStoredAliasesToBagKeys(ids)
  let activeId = bag.activeId
  if (activeId && !ids.has(activeId)) {
    activeId = entries[0]?.id ?? null
  }
  return { activeId, entries }
}

function readDraft(): string[] {
  try {
    return parseDraft(localStorage.getItem(DRAFT_KEY))
  } catch {
    return []
  }
}

function writeDraft(wires: readonly string[]): void {
  try {
    const serialized = serializeDraft(wires)
    if (!serialized) localStorage.removeItem(DRAFT_KEY)
    else localStorage.setItem(DRAFT_KEY, serialized)
  } catch {
    /* ignore */
  }
}

/**
 * Textarea draft slots, or the explicitly active cache entry.
 * Does not fall back to an arbitrary LRU item — after Clear, refresh stays empty.
 */
export function getStoredWires(): string[] {
  const draft = readDraft()
  if (draft.length > 0) return draft
  const bag = readBag()
  if (bag.activeId) {
    const hit = bag.entries.find((e) => e.id === bag.activeId)
    if (hit) return [...hit.wires]
  }
  return []
}

/** @deprecated Prefer getStoredWires — returns the first slot only. */
export function getStoredWire(): string {
  return getStoredWires()[0] ?? ''
}

/** Persist the textarea draft slots (does not grow the LRU list). */
export function setStoredWires(wires: readonly string[]): void {
  writeDraft(wires)
}

/** @deprecated Prefer setStoredWires */
export function setStoredWire(wire: string): void {
  setStoredWires(wire.trim() ? [wire] : [])
}

/**
 * Remember a successfully decoded session (one tx or a continuation bundle).
 * Same fingerprint updates in place; oldest entries drop past the cap.
 */
export function rememberDecodedWires(wires: readonly string[]): void {
  const normalized = normalizeWires(wires)
  if (normalized.length === 0) return
  writeDraft(normalized)
  const id = aliasBagKeyForWires(normalized)
  if (id === 'raw:') return

  const bag = readBag()
  const now = Date.now()
  const rest = bag.entries.filter((e) => e.id !== id)
  writeBag(
    enforceLimit({
      activeId: id,
      entries: [{ id, wires: normalized, touchedAt: now }, ...rest],
    }),
  )
}

/** @deprecated Prefer rememberDecodedWires */
export function rememberDecodedWire(wire: string): void {
  rememberDecodedWires([wire])
}

/** Remove one session that matches this wire list (or a single-wire id). */
export function removeStoredWires(wires: readonly string[]): void {
  const normalized = normalizeWires(wires)
  if (normalized.length === 0) {
    writeDraft([])
    return
  }
  const id = aliasBagKeyForWires(normalized)
  const bag = readBag()
  const hit = bag.entries.find((e) => e.id === id)
  if (hit) clearStoredAliases(hit.id)
  else clearStoredAliases(id)
  const entries = bag.entries.filter((e) => e.id !== id)
  const activeId =
    bag.activeId === id ? (entries[0]?.id ?? null) : bag.activeId
  writeBag(enforceLimit({ activeId, entries }))
  const draft = readDraft()
  if (
    draft.length === normalized.length &&
    draft.every((w, i) => w === normalized[i])
  ) {
    writeDraft([])
  }
}

/** @deprecated Prefer removeStoredWires */
export function removeStoredWire(wire: string): void {
  removeStoredWires([wire])
}

/**
 * Clear the explorer session: drop the draft, forget the current session’s cache
 * entry + aliases, and leave no active transaction (do not promote another LRU item).
 */
export function clearStoredWire(): void {
  const draft = readDraft()
  const bag = readBag()
  const active = bag.activeId
    ? bag.entries.find((e) => e.id === bag.activeId)
    : undefined
  const current = draft.length > 0 ? draft : (active?.wires ?? [])

  if (current.length > 0) {
    const id = aliasBagKeyForWires(current)
    const hit = bag.entries.find((e) => e.id === id)
    if (hit) clearStoredAliases(hit.id)
    else clearStoredAliases(id)
    writeBag(
      enforceLimit({
        activeId: null,
        entries: bag.entries.filter((e) => e.id !== id),
      }),
    )
  } else if (bag.activeId != null) {
    writeBag(enforceLimit({ ...bag, activeId: null }))
  }

  writeDraft([])
  try {
    localStorage.removeItem(LEGACY_KEY)
  } catch {
    /* ignore */
  }
}

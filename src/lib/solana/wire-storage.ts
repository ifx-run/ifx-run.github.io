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
/** Legacy single-wire draft (plain wire string). Never store a JSON array here. */
const DRAFT_KEY = 'ifx.run.wireDraft'
/** Structured multi-slot draft — always `{"v":1,"wires":string[]}`. */
const DRAFT_SLOTS_KEY = 'ifx.run.wireDraftSlots'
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

type DraftSlotsPayload = {
  v: 1
  wires: string[]
}

function emptyBag(): WireCacheBag {
  return { activeId: null, entries: [] }
}

function normalizeWires(wires: readonly string[]): string[] {
  const next = wires.map((w) => (typeof w === 'string' ? w : ''))
  while (next.length > 1 && !next[next.length - 1]!.trim()) {
    next.pop()
  }
  return next.map((w) => w.trim()).filter(Boolean)
}

/**
 * If `text` is a JSON string-array (mistakenly pasted / restored as one slot),
 * expand it to individual wires. Otherwise null.
 */
export function expandMistakenWireListJson(text: string): string[] | null {
  const trimmed = text.trim()
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (!Array.isArray(parsed) || parsed.length < 2) return null
    if (!parsed.every((x) => typeof x === 'string' && String(x).trim())) {
      return null
    }
    const wires = normalizeWires(parsed as string[])
    return wires.length >= 2 ? wires : null
  } catch {
    return null
  }
}

/** Expand a slots list that collapsed a JSON wire-list into one textarea. */
export function coerceStoredSlots(slots: readonly string[]): string[] {
  if (slots.length === 1) {
    const expanded = expandMistakenWireListJson(slots[0] ?? '')
    if (expanded) return expanded
  }
  return normalizeWires(slots)
}

function coerceEntry(raw: unknown): WireCacheEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.id !== 'string' || typeof obj.touchedAt !== 'number') {
    return null
  }
  if (Array.isArray(obj.wires)) {
    const wires = coerceStoredSlots(
      obj.wires.filter((x): x is string => typeof x === 'string'),
    )
    if (wires.length === 0) return null
    return { id: obj.id, wires, touchedAt: obj.touchedAt }
  }
  // Legacy single-wire entries.
  if (typeof obj.wire === 'string' && obj.wire.trim()) {
    const wires = coerceStoredSlots([obj.wire.trim()])
    if (wires.length === 0) return null
    return {
      id: obj.id,
      wires,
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
      writeDraft([wire])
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

function parseDraftSlotsPayload(raw: string | null): string[] | null {
  if (raw == null || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    const obj = parsed as Record<string, unknown>
    if (obj.v !== 1 || !Array.isArray(obj.wires)) return null
    return coerceStoredSlots(
      obj.wires.filter((x): x is string => typeof x === 'string'),
    )
  } catch {
    return null
  }
}

/**
 * Migrate legacy `wireDraft` values:
 * - plain wire → [wire]
 * - accidental JSON string array from the previous multi-draft format → expanded
 */
function parseLegacyDraftKey(raw: string | null): string[] {
  if (raw == null) return []
  const trimmed = raw.trim()
  if (!trimmed) return []
  const expanded = expandMistakenWireListJson(trimmed)
  if (expanded) return expanded
  // Do not treat a single-element JSON array as a wire list envelope.
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (
        Array.isArray(parsed) &&
        parsed.length === 1 &&
        typeof parsed[0] === 'string'
      ) {
        return coerceStoredSlots([parsed[0]])
      }
    } catch {
      /* plain text */
    }
  }
  return coerceStoredSlots([trimmed])
}

function readDraft(): string[] {
  try {
    const fromSlots = parseDraftSlotsPayload(
      localStorage.getItem(DRAFT_SLOTS_KEY),
    )
    if (fromSlots && fromSlots.length > 0) return fromSlots

    const legacy = parseLegacyDraftKey(localStorage.getItem(DRAFT_KEY))
    if (legacy.length > 0) {
      // Promote into the structured key and scrub JSON pollution from DRAFT_KEY.
      writeDraft(legacy)
      return legacy
    }
  } catch {
    /* ignore */
  }
  return []
}

function writeDraft(wires: readonly string[]): void {
  try {
    const normalized = normalizeWires(wires)
    if (normalized.length === 0) {
      localStorage.removeItem(DRAFT_SLOTS_KEY)
      localStorage.removeItem(DRAFT_KEY)
      return
    }
    const payload: DraftSlotsPayload = { v: 1, wires: normalized }
    localStorage.setItem(DRAFT_SLOTS_KEY, JSON.stringify(payload))
    // Keep legacy key as the first wire only (never a JSON array).
    localStorage.setItem(DRAFT_KEY, normalized[0]!)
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
    if (hit) return coerceStoredSlots(hit.wires)
  }
  return []
}

/** @deprecated Prefer getStoredWires — returns the first slot only. */
export function getStoredWire(): string {
  return getStoredWires()[0] ?? ''
}

/** Persist the textarea draft slots (does not grow the LRU list). */
export function setStoredWires(wires: readonly string[]): void {
  writeDraft(coerceStoredSlots(wires))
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
  const normalized = coerceStoredSlots(wires)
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
  const normalized = coerceStoredSlots(wires)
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

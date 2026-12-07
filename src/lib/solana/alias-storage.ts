import { getBuiltinAddressLabelMap } from './builtin-addresses'
import { decodeWireInput } from './bytes'
import {
  getGlobalAddressAliasMap,
  hasGlobalAddressAlias,
} from './global-alias-storage'

const STORAGE_KEY = 'ifx.run.bindingAliases'

type AliasBag = Record<string, Record<string, string>>

/** FNV-1a 64-bit — stable across hex / base58 / base64 of the same bytes. */
function fingerprintBytes(bytes: Uint8Array): string {
  let h = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i]!)
    h = (h * prime) & 0xffffffffffffffffn
  }
  return `${bytes.length.toString(16)}-${h.toString(16).padStart(16, '0')}`
}

/**
 * Storage bag key for a pasted wire string.
 * Same transaction bytes → same key, regardless of encoding.
 */
export function wireAliasBagKey(wire: string): string {
  const trimmed = wire.trim()
  if (!trimmed) return 'raw:'
  try {
    return `w:${fingerprintBytes(decodeWireInput(trimmed).bytes)}`
  } catch {
    return `raw:${trimmed}`
  }
}

/**
 * Alias bag for one wire, or a continuation session (`s:w:…+w:…`).
 * Callers may also pass an already-canonical bag key.
 */
export function aliasBagKeyForWires(wires: readonly string[]): string {
  const trimmed = wires.map((w) => w.trim()).filter(Boolean)
  if (trimmed.length === 0) return 'raw:'
  if (trimmed.length === 1) return wireAliasBagKey(trimmed[0]!)
  return `s:${trimmed.map((w) => wireAliasBagKey(w)).join('+')}`
}

function isCanonicalKey(key: string): boolean {
  return (
    key.startsWith('w:') || key.startsWith('raw:') || key.startsWith('s:')
  )
}

/** Accept a wire paste or an already-canonical bag key. */
function resolveBagKey(wireOrKey: string): string {
  const trimmed = wireOrKey.trim()
  if (!trimmed) return 'raw:'
  if (isCanonicalKey(trimmed)) return trimmed
  return wireAliasBagKey(trimmed)
}

/** Rewrite legacy wire-string keys to byte fingerprints (idempotent). */
function migrateBag(map: AliasBag): { map: AliasBag; changed: boolean } {
  let changed = false
  const next: AliasBag = {}
  const entries = Object.entries(map)
  // Canonical keys first so they win over legacy wire-string duplicates.
  const ordered = [
    ...entries.filter(([k]) => isCanonicalKey(k)),
    ...entries.filter(([k]) => !isCanonicalKey(k)),
  ]
  for (const [key, aliases] of ordered) {
    if (!aliases || typeof aliases !== 'object') {
      changed = true
      continue
    }
    const canon = isCanonicalKey(key) ? key : wireAliasBagKey(key)
    if (canon !== key) changed = true
    const prev = next[canon]
    if (!prev) {
      next[canon] = { ...aliases }
    } else {
      next[canon] = { ...aliases, ...prev }
      changed = true
    }
  }
  return { map: next, changed }
}

function readBag(): AliasBag {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const { map, changed } = migrateBag(parsed as AliasBag)
    if (changed) writeBag(map)
    return map
  } catch {
    return {}
  }
}

function writeBag(map: AliasBag): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    /* quota / private mode */
  }
}

/** Aliases keyed by transaction wire bytes (or session bag key). */
export function getStoredAliases(wireOrKey: string): Record<string, string> {
  const key = resolveBagKey(wireOrKey)
  if (key === 'raw:') return {}
  return { ...(readBag()[key] ?? {}) }
}

/**
 * Display map for a wire/session:
 * builtin < user global < local tx overrides.
 * Binding keys (`frame:index`) only exist locally.
 */
export function getMergedAliases(wireOrKey: string): Record<string, string> {
  return {
    ...getBuiltinAddressLabelMap(),
    ...getGlobalAddressAliasMap(),
    ...getStoredAliases(wireOrKey),
  }
}

/** True when the address has a user-owned name (global or this tx), not only builtin. */
export function hasUserAddressAlias(
  wireOrKey: string,
  address: string,
): boolean {
  const addr = address.trim()
  if (!addr) return false
  if (hasGlobalAddressAlias(addr)) return true
  return Boolean(getStoredAliases(wireOrKey)[addr]?.trim())
}

export function setStoredAlias(
  wireOrKey: string,
  aliasKey: string,
  name: string,
): void {
  const key = resolveBagKey(wireOrKey)
  if (key === 'raw:') return
  const map = readBag()
  const entry = { ...(map[key] ?? {}) }
  const trimmed = name.trim()
  if (!trimmed) delete entry[aliasKey]
  else entry[aliasKey] = trimmed
  if (Object.keys(entry).length === 0) delete map[key]
  else map[key] = entry
  writeBag(map)
}

export function clearStoredAliases(wireOrKey?: string): void {
  try {
    if (wireOrKey === undefined) {
      localStorage.removeItem(STORAGE_KEY)
      return
    }
    const key = resolveBagKey(wireOrKey)
    if (key === 'raw:') return
    const map = readBag()
    if (!(key in map)) return
    delete map[key]
    writeBag(map)
  } catch {
    /* ignore */
  }
}

/** Replace all aliases for this wire/session (empty map clears). */
export function replaceStoredAliases(
  wireOrKey: string,
  aliases: Record<string, string>,
): void {
  const key = resolveBagKey(wireOrKey)
  if (key === 'raw:') return
  const map = readBag()
  const cleaned: Record<string, string> = {}
  for (const [aliasKey, name] of Object.entries(aliases)) {
    const trimmed = name.trim()
    if (trimmed) cleaned[aliasKey] = trimmed
  }
  if (Object.keys(cleaned).length === 0) delete map[key]
  else map[key] = cleaned
  writeBag(map)
}

/** Merge aliases for this wire; imported names win on conflict. */
export function mergeStoredAliases(
  wire: string,
  aliases: Record<string, string>,
): void {
  replaceStoredAliases(wire, { ...getStoredAliases(wire), ...aliases })
}

/** Drop alias bags whose keys are not in `keep` (LRU wire-cache eviction). */
export function pruneStoredAliasesToBagKeys(keep: ReadonlySet<string>): void {
  try {
    const map = readBag()
    let changed = false
    for (const key of Object.keys(map)) {
      if (!keep.has(key)) {
        delete map[key]
        changed = true
      }
    }
    if (changed) writeBag(map)
  } catch {
    /* ignore */
  }
}

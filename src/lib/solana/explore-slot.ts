import { wireAliasBagKey } from './alias-storage'
import {
  exploreFromWire,
  exploreFromWireResolvingAlts,
  type ExploredTransaction,
} from './parse-tx'
import { looksLikeSignature } from './signature'
import { getCachedWireForSignature } from './signature-wire-cache'
import type { MergeTxInput } from './continuation-session'

export type SlotExploreResult = MergeTxInput & {
  /** Signature still needs RPC fetch. */
  needsSigRpc: boolean
}

/** Stable identity keys for a slot (signature and/or wire fingerprint). */
export function slotTxKeys(slot: SlotExploreResult): string[] {
  const keys: string[] = []
  if (slot.explored?.signature) {
    keys.push(`sig:${slot.explored.signature}`)
  }
  const ingress = slot.ingress.trim()
  if (looksLikeSignature(ingress)) {
    keys.push(`sig:${ingress}`)
  }
  const wire =
    slot.wire?.trim() ||
    (ingress && !looksLikeSignature(ingress) ? ingress : '')
  if (wire) {
    const fp = wireAliasBagKey(wire)
    keys.push(fp === 'raw:' ? `text:${wire}` : fp)
  }
  return [...new Set(keys)]
}

/**
 * Keep the first occurrence of each tx; later duplicates are excluded from
 * the session and get `error` set (ingress text is left for the user to edit).
 */
export function dedupeSlotResults(
  results: readonly SlotExploreResult[],
  duplicateMessage: string,
): SlotExploreResult[] {
  const seen = new Set<string>()
  return results.map((slot) => {
    const keys = slotTxKeys(slot)
    if (keys.length === 0) return slot
    if (keys.some((k) => seen.has(k))) {
      return {
        ...slot,
        explored: null,
        error: duplicateMessage,
        needsSigRpc: false,
      }
    }
    for (const k of keys) seen.add(k)
    return slot
  })
}

/** Offline explore one ingress slot (wire or cached signature). */
export function exploreSlot(ingressRaw: string): SlotExploreResult {
  const ingress = ingressRaw.trim()
  if (!ingress) {
    return {
      ingress: '',
      wire: null,
      explored: null,
      error: null,
      needsSigRpc: false,
    }
  }

  if (looksLikeSignature(ingress)) {
    const cached = getCachedWireForSignature(ingress)
    if (!cached) {
      return {
        ingress,
        wire: null,
        explored: null,
        error: null,
        needsSigRpc: true,
      }
    }
    try {
      const explored = exploreFromWire(cached)
      return {
        ingress,
        wire: cached,
        explored,
        error: null,
        needsSigRpc: false,
      }
    } catch (e) {
      return {
        ingress,
        wire: cached,
        explored: null,
        error: e instanceof Error ? e.message : 'decode failed',
        needsSigRpc: false,
      }
    }
  }

  try {
    const explored = exploreFromWire(ingress)
    return {
      ingress,
      wire: ingress,
      explored,
      error: null,
      needsSigRpc: false,
    }
  } catch (e) {
    return {
      ingress,
      wire: null,
      explored: null,
      error: e instanceof Error ? e.message : 'decode failed',
      needsSigRpc: false,
    }
  }
}

export async function resolveSlotAlts(
  wire: string,
  rpcUrl: string,
  signal?: AbortSignal,
): Promise<ExploredTransaction> {
  return exploreFromWireResolvingAlts(wire, rpcUrl, signal)
}

/** Prefer signature for URL segments when the explored tx has one. */
export function urlSegmentForSlot(slot: SlotExploreResult): string | null {
  const ingress = slot.ingress.trim()
  if (!ingress) return null
  if (slot.explored?.signature) return slot.explored.signature
  if (looksLikeSignature(ingress)) return ingress
  if (slot.wire) return slot.wire
  return ingress
}

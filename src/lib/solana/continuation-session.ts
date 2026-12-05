import {
  rebindFrameBindings,
  type ExploredInstruction,
  type ExploredTransaction,
  type PacketMeta,
} from './parse-tx'
import { aliasBagKeyForWires } from './alias-storage'

export type SessionInstruction = ExploredInstruction & {
  /** Index of the source tx within the continuation session. */
  txIndex: number
  /** Original instruction index inside that tx. */
  localIndex: number
}

export type ContinuationTxView = {
  /** Slot text used for decode (wire or still-pending signature). */
  ingress: string
  /** Wire bytes string when decoded; null if still a pending signature. */
  wire: string | null
  explored: ExploredTransaction | null
  error: string | null
}

export type ContinuationSession = {
  txs: ContinuationTxView[]
  /** Flattened, session-rebound instructions (only from txs with altResolved). */
  instructions: SessionInstruction[]
  /** True when any decoded tx still needs ALT RPC. */
  needsAltRpc: boolean
  /** True when every decoded non-empty tx has altResolved (or there are none). */
  altResolved: boolean
  /** Alias bag key for the session (single-wire or `s:…`). */
  aliasBagKey: string
  /** Decoded tx count (non-null explored). */
  decodedCount: number
}

export type MergeTxInput = {
  ingress: string
  wire: string | null
  explored: ExploredTransaction | null
  error: string | null
}

/**
 * Merge ordered per-tx explore results into one continuation session.
 * Binding cursor runs across tx boundaries (reset/create still clear).
 */
export function mergeContinuationSession(
  txs: readonly MergeTxInput[],
): ContinuationSession {
  const views: ContinuationTxView[] = txs.map((t) => ({
    ingress: t.ingress,
    wire: t.wire,
    explored: t.explored,
    error: t.error,
  }))

  const wiresForAlias = views
    .map((v) => v.wire?.trim() || '')
    .filter(Boolean)

  const pieces: {
    txIndex: number
    localIndex: number
    ix: ExploredInstruction
  }[] = []

  let needsAltRpc = false
  let pendingAlt = false
  let decodedCount = 0

  for (let txIndex = 0; txIndex < views.length; txIndex++) {
    const explored = views[txIndex]!.explored
    if (!explored) continue
    decodedCount++
    if (explored.needsAltRpc) {
      needsAltRpc = true
      pendingAlt = true
      continue
    }
    if (!explored.altResolved) {
      pendingAlt = true
      continue
    }
    for (const ix of explored.instructions) {
      pieces.push({ txIndex, localIndex: ix.index, ix })
    }
  }

  const rebound = rebindFrameBindings(pieces.map((p) => p.ix))
  const instructions: SessionInstruction[] = rebound.map((ix, i) => ({
    ...ix,
    index: i,
    txIndex: pieces[i]!.txIndex,
    localIndex: pieces[i]!.localIndex,
  }))

  return {
    txs: views,
    instructions,
    needsAltRpc,
    altResolved: decodedCount > 0 && !pendingAlt,
    aliasBagKey: aliasBagKeyForWires(wiresForAlias),
    decodedCount,
  }
}

export function packetForTx(
  explored: ExploredTransaction | null,
): PacketMeta | null {
  return explored?.packet ?? null
}

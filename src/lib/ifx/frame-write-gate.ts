import { isBuiltinPublicFrame } from '../solana/builtin-addresses'
import type { ExploredInstruction } from '../solana/parse-tx'
import type { DecodedLetBinding } from './decode-let'

export type FramePrivacy = 'private' | 'public' | 'unknown'

export type FrameWriteGateInfo = {
  privacy: FramePrivacy
  authority?: string
}

/** Ifx instructions that prepend `authority` at `remaining[0]` on private Frames. */
export function isIfxWriteGateIx(ix: {
  isIfx: boolean
  ifxName?: string
  l1?: { args: { kind: string } }
}): boolean {
  if (!ix.isIfx) return false
  const kind = ix.l1?.args.kind
  const name = ix.ifxName
  return (
    kind === 'reset_frame' ||
    kind === 'let' ||
    kind === 'let_patched_cpi' ||
    name === 'ifx_reset_frame' ||
    name === 'ifx_let' ||
    name === 'ifx_let_patched_cpi'
  )
}

function maxLetAccountIndex(bindings: readonly DecodedLetBinding[]): number | null {
  let max: number | null = null
  const bump = (idx: number) => {
    if (max === null || idx > max) max = idx
  }
  for (const b of bindings) {
    if (b.kind === 'accountDataSlice') {
      bump(b.accountIndex)
      bump(b.expectedProgramOwner)
    } else if (b.kind === 'foreignFrameValue') {
      bump(b.accountIndex)
    } else if ('accountIndex' in b && typeof b.accountIndex === 'number') {
      bump(b.accountIndex)
    }
  }
  return max
}

/**
 * Infer whether each Frame in a transaction/session is private (write-gated)
 * or public (no authority signer in `remaining[0]`).
 *
 * Signals (strongest first):
 * 1. Known mainnet public Frames (`builtin-addresses`).
 * 2. `ifx_create_frame` (`authority === frame` → public; else private when
 *    consistent with signers / not equal to frame).
 * 3. `ifx_close_frame` (always private; `keys[0]` is `authority`).
 * 4. `ifx_reset_frame` (1 account → public; 2+ accounts with signer `keys[1]` → private).
 * 5. Hard elimination across all write-gate ixs on the Frame (`keys[1]` must be
 *    the same signer and skipping it must not go out of bounds).
 * 6. Structural shape of `ifx_let_patched_cpi` / `ifx_let` (`keys[1]` is signer
 *    and remaining length matches skipping 1 leading authority, or CPI program
 *    at `accountsStart === 0` cannot be a signer).
 */
export function inferFrameWriteGates(
  instructions: readonly ExploredInstruction[],
): Map<string, FrameWriteGateInfo> {
  const result = new Map<string, FrameWriteGateInfo>()
  const writeIxsByFrame = new Map<string, ExploredInstruction[]>()

  const setCertain = (frame: string, info: FrameWriteGateInfo) => {
    const prev = result.get(frame)
    if (!prev || prev.privacy === 'unknown') {
      result.set(frame, info)
    } else if (!prev.authority && info.authority) {
      result.set(frame, { ...prev, authority: info.authority })
    }
  }

  for (const ix of instructions) {
    if (!ix.isIfx) continue
    const kind = ix.l1?.args.kind
    const name = ix.ifxName

    if (kind === 'create_frame' || name === 'ifx_create_frame') {
      const frame = ix.accounts[1]?.address
      if (!frame) continue
      if (isBuiltinPublicFrame(frame)) {
        setCertain(frame, { privacy: 'public' })
        continue
      }
      if (ix.l1?.args.kind === 'create_frame') {
        const auth = ix.l1.args.authority
        if (auth === frame) {
          setCertain(frame, { privacy: 'public', authority: auth })
        } else {
          // Non-self authority is typically on-curve (private); Pass 2 still
          // validates `keys[1].role.signer` per instruction before shifting.
          setCertain(frame, { privacy: 'private', authority: auth })
        }
      }
      continue
    }

    if (kind === 'close_frame' || name === 'ifx_close_frame') {
      const frame = ix.accounts[1]?.address
      const auth = ix.accounts[0]?.address
      if (frame) {
        setCertain(frame, { privacy: 'private', authority: auth })
      }
      continue
    }

    // assert / assert_multi may use program-id sentinel instead of Frame (0.2.1+).
    if (
      kind === 'assert' ||
      kind === 'assert_multi' ||
      name === 'ifx_assert' ||
      name === 'ifx_assert_multi'
    ) {
      continue
    }

    const frame = ix.accounts[0]?.address
    if (!frame) continue

    if (isBuiltinPublicFrame(frame)) {
      setCertain(frame, { privacy: 'public' })
    }

    if (kind === 'reset_frame' || name === 'ifx_reset_frame') {
      if (ix.accounts.length === 1) {
        setCertain(frame, { privacy: 'public' })
      } else if (ix.accounts.length >= 2 && ix.accounts[1]?.role.signer) {
        setCertain(frame, {
          privacy: 'private',
          authority: ix.accounts[1].address,
        })
      }
      const list = writeIxsByFrame.get(frame) ?? []
      list.push(ix)
      writeIxsByFrame.set(frame, list)
      continue
    }

    if (isIfxWriteGateIx(ix)) {
      const list = writeIxsByFrame.get(frame) ?? []
      list.push(ix)
      writeIxsByFrame.set(frame, list)
    }
  }

  // Pass 2: eliminate impossible private Frames and inspect write-ix shapes.
  for (const [frame, ixs] of writeIxsByFrame) {
    const existing = result.get(frame)
    if (existing && existing.privacy !== 'unknown') continue

    let canBePrivate = true
    let candidateAuthority: string | null = null
    let strongPrivateSignal = false

    for (const ix of ixs) {
      const k1 = ix.accounts[1]
      if (!k1 || !k1.role.signer) {
        canBePrivate = false
        break
      }
      if (candidateAuthority === null) {
        candidateAuthority = k1.address
      } else if (candidateAuthority !== k1.address) {
        canBePrivate = false
        break
      }

      const args = ix.l1?.args
      if (!args) continue

      if (args.kind === 'let_patched_cpi') {
        const end = args.cpi.accountsStart + args.cpi.accountsLen
        if (2 + end > ix.accounts.length) {
          canBePrivate = false
          break
        }
        // Exact remaining length with 1 leading authority, or CPI program at
        // accountsStart === 0 cannot be a transaction signer.
        if (
          2 + end === ix.accounts.length ||
          (args.cpi.accountsStart === 0 && !ix.accounts[2]?.role.signer)
        ) {
          strongPrivateSignal = true
        }
      } else if (args.kind === 'let') {
        const maxIdx = maxLetAccountIndex(args.bindings)
        if (maxIdx !== null && 2 + maxIdx >= ix.accounts.length) {
          canBePrivate = false
          break
        }
        if (
          (maxIdx === null && ix.accounts.length === 2) ||
          (maxIdx !== null && 2 + maxIdx + 1 === ix.accounts.length)
        ) {
          strongPrivateSignal = true
        }
      }
    }

    if (!canBePrivate) {
      result.set(frame, { privacy: 'public' })
    } else if (strongPrivateSignal && candidateAuthority) {
      result.set(frame, { privacy: 'private', authority: candidateAuthority })
    } else {
      result.set(frame, { privacy: 'unknown' })
    }
  }

  return result
}

/**
 * True when `ix` has a prepended write-gate `authority` account at `keys[1]`,
 * so business `remaining_accounts` start at `keys[2]` instead of `keys[1]`.
 */
export function ixHasWriteAuthority(
  ix: ExploredInstruction,
  gates: ReadonlyMap<string, FrameWriteGateInfo>,
): boolean {
  if (!isIfxWriteGateIx(ix)) return false
  const frame = ix.accounts[0]?.address
  if (!frame) return false
  const info = gates.get(frame)
  if (info?.privacy !== 'private') return false
  const k1 = ix.accounts[1]
  if (!k1 || !k1.role.signer) return false
  if (info.authority && k1.address !== info.authority) return false
  return true
}

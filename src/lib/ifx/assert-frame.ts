import type { DecodedExpr } from './decode-expr'
import { anyExprNeedsFrame, exprNeedsFrame } from './expr-needs-frame'
import { isIfxProgramId } from './program-ids'

/**
 * Anchor optional-None sentinel: when `ifx_assert` / `ifx_assert_multi`
 * omit Frame (0.2.1+), keys[0] is the Ifx program id.
 */
export function isAssertFrameSentinel(
  address: string | undefined,
  programId?: string,
): boolean {
  if (!address) return false
  if (programId && address === programId) return true
  return isIfxProgramId(address)
}

export function isAssertLikeIx(ix: {
  ifxName?: string
  l1?: { args: { kind: string } }
}): boolean {
  const kind = ix.l1?.args.kind
  const name = ix.ifxName
  return (
    kind === 'assert' ||
    kind === 'assert_multi' ||
    name === 'ifx_assert' ||
    name === 'ifx_assert_multi'
  )
}

/**
 * Whether this assert ix omitted Frame on-wire (program-id sentinel at keys[0]).
 */
export function assertFrameOmitted(ix: {
  ifxName?: string
  programId?: string
  accounts?: readonly { address: string }[]
  l1?: { args: { kind: string } }
}): boolean {
  if (!isAssertLikeIx(ix)) return false
  return isAssertFrameSentinel(ix.accounts?.[0]?.address, ix.programId)
}

/** Cond(s) on this assert need Frame data (tape / frame ambient). */
export function assertCondNeedsFrame(args: {
  kind: string
  cond?: DecodedExpr
  conds?: DecodedExpr[]
}): boolean {
  if (args.kind === 'assert' && args.cond) return exprNeedsFrame(args.cond)
  if (args.kind === 'assert_multi' && args.conds)
    return anyExprNeedsFrame(args.conds)
  return false
}

import type { DecodedExpr } from './decode-expr'

/**
 * True when evaluating `expr` reads the instruction's Frame (tape slot or
 * `frameGeneration` / `frameIndexCount` / `frameAuthority`).
 *
 * Pure constants and sysvar ambient exprs return `false`.
 * Mirrors `@ifx-run/sdk` `exprNeedsFrame` (0.2.1+ optional Frame on assert).
 */
export function exprNeedsFrame(e: DecodedExpr): boolean {
  switch (e.op) {
    case 'value':
    case 'frameGeneration':
    case 'frameIndexCount':
    case 'frameAuthority':
      return true
    case 'sysvarClockSlot':
    case 'sysvarClockEpochStartTimestamp':
    case 'sysvarClockEpoch':
    case 'sysvarClockLeaderScheduleEpoch':
    case 'sysvarClockUnixTimestamp':
    case 'constBool':
    case 'constU8':
    case 'constU16':
    case 'constU32':
    case 'constU64':
    case 'constU128':
    case 'constI8':
    case 'constI16':
    case 'constI32':
    case 'constI64':
    case 'constI128':
    case 'constF32':
    case 'constF64':
    case 'constPubkey':
      return false
    case 'sysvarRentMinimumBalance':
      return exprNeedsFrame(e.dataLen)
    default:
      if ('args' in e) {
        return e.args.some(exprNeedsFrame)
      }
      return false
  }
}

/** True when any condition in an assert_multi list needs Frame. */
export function anyExprNeedsFrame(conds: readonly DecodedExpr[]): boolean {
  return conds.some(exprNeedsFrame)
}

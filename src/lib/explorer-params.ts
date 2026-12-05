/** Legacy query keys (still accepted, then redirected to `/explorer/:ingress`). */
const SIGNATURE_KEYS = ['hash', 'sig', 'signature'] as const
const WIRE_KEYS = ['tx', 'wire'] as const

/** Soft cap for shareable explorer URLs (browser/proxy practical limit). */
export const MAX_EXPLORER_PATH_CHARS = 7800

/**
 * Read a one-shot legacy query ingress (`?hash=` / `?tx=` …).
 * Prefer signature keys, then wire/tx.
 */
export function explorerIngressFromSearchParams(
  params: URLSearchParams,
): string | null {
  for (const key of SIGNATURE_KEYS) {
    const v = params.get(key)?.trim()
    if (v) return v
  }
  for (const key of WIRE_KEYS) {
    const v = params.get(key)?.trim()
    if (v) return v
  }
  return null
}

export function hasExplorerSearchIngress(params: URLSearchParams): boolean {
  return explorerIngressFromSearchParams(params) != null
}

function decodePathSegment(raw: string): string | null {
  let value = raw.trim()
  if (!value) return null
  try {
    value = decodeURIComponent(value).trim()
  } catch {
    /* keep raw */
  }
  return value || null
}

/**
 * Path segment from `/explorer/:ingress`, or null on `/explorer`.
 * The segment may be a tx signature/hash or wire bytes (hex / base58 / base64).
 */
export function explorerIngressFromParam(
  ingress: string | undefined | null,
): string | null {
  if (ingress == null) return null
  return decodePathSegment(ingress)
}

/** @deprecated Use explorerIngressFromParam */
export const explorerSignatureFromParam = explorerIngressFromParam

/**
 * Ordered ingress list from `/explorer` or `/explorer/<a>/<b>/…` (basename-aware).
 * Empty trailing path → `[]`.
 */
export function explorerIngressListFromPathname(
  pathname: string,
  basename: string = typeof import.meta !== 'undefined'
    ? String(import.meta.env.BASE_URL ?? '').replace(/\/$/, '')
    : '',
): string[] {
  let path = pathname
  if (basename && path.startsWith(basename)) {
    path = path.slice(basename.length) || '/'
  }
  const m = /^\/explorer(?:\/(.*))?\/?$/.exec(path)
  if (!m) return []
  const rest = m[1]
  if (!rest) return []
  const out: string[] = []
  for (const seg of rest.split('/')) {
    const decoded = decodePathSegment(seg)
    if (decoded) out.push(decoded)
  }
  return out
}

/**
 * Pathname ingress when the URL is `/explorer/<ingress>` (basename-aware).
 * Used for first paint before the router hook is ready — first segment only.
 */
export function explorerIngressFromPathname(
  pathname: string,
  basename?: string,
): string | null {
  return explorerIngressListFromPathname(pathname, basename)[0] ?? null
}

/** @deprecated Use explorerIngressFromPathname */
export const explorerSignatureFromPathname = explorerIngressFromPathname

/**
 * Canonical explorer location: `/explorer` or `/explorer/<a>/<b>/…`.
 * Prefer signature/hash segments when callers have them; wire must be URL-encoded.
 */
export function explorerPathFromIngresses(
  ingresses: readonly (string | null | undefined)[],
): { path: string; tooLong: boolean } {
  const filled = ingresses
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter(Boolean)
  if (filled.length === 0) return { path: '/explorer', tooLong: false }
  const path = `/explorer/${filled.map((s) => encodeURIComponent(s)).join('/')}`
  return { path, tooLong: path.length > MAX_EXPLORER_PATH_CHARS }
}

/**
 * Canonical explorer location for a single ingress (legacy helper).
 */
export function explorerPath(ingress: string | null | undefined): string {
  return explorerPathFromIngresses(ingress ? [ingress] : []).path
}

/** Compare two ordered ingress lists (trim-aware). */
export function sameIngressList(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.trim() !== b[i]!.trim()) return false
  }
  return true
}

/** Initial textarea value(s) from path, then legacy query (not localStorage). */
export function explorerIngressListFromLocation(
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : '',
  search: string = typeof window !== 'undefined' ? window.location.search : '',
): string[] {
  const fromPath = explorerIngressListFromPathname(pathname)
  if (fromPath.length > 0) return fromPath
  const fromQuery = explorerIngressFromSearchParams(new URLSearchParams(search))
  return fromQuery ? [fromQuery] : []
}

/** @deprecated Prefer explorerIngressListFromLocation */
export function explorerIngressFromLocation(
  pathname: string = typeof window !== 'undefined' ? window.location.pathname : '',
  search: string = typeof window !== 'undefined' ? window.location.search : '',
): string | null {
  return explorerIngressListFromLocation(pathname, search)[0] ?? null
}

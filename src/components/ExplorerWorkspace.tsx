import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  Fragment,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom'
import { useApp } from '../context/AppContext'
import {
  explorerIngressFromSearchParams,
  explorerIngressListFromLocation,
  explorerIngressListFromPathname,
  explorerPath,
  explorerPathFromIngresses,
  hasExplorerSearchIngress,
  sameIngressList,
} from '../lib/explorer-params'
import {
  mergeContinuationSession,
  type ContinuationSession,
  type SessionInstruction,
} from '../lib/solana/continuation-session'
import {
  dedupeSlotResults,
  exploreSlot,
  resolveSlotAlts,
  slotUrlOriginForIngress,
  urlSegmentForSlot,
  wireAsBase58,
  type SlotExploreResult,
  type SlotUrlOrigin,
} from '../lib/solana/explore-slot'
import {
  type ExploredInstruction,
  type ExploredTransaction,
} from '../lib/solana/parse-tx'
import {
  decodeWireInput,
  formatBytes,
  shortenAddress,
  type DataEncoding,
} from '../lib/solana/bytes'
import {
  DEFAULT_RPC_URL,
  DEVNET_RPC_URL,
  getStoredRpcUrl,
  setStoredRpcUrl,
} from '../lib/solana/rpc'
import {
  clearStoredWire,
  coerceStoredSlots,
  getStoredWires,
  rememberDecodedWires,
  setStoredWires,
} from '../lib/solana/wire-storage'
import {
  clearStoredAliases,
  getMergedAliases,
  getStoredAliases,
  hasUserAddressAlias,
  mergeStoredAliases,
  setStoredAlias,
} from '../lib/solana/alias-storage'
import {
  buildGlobalAddressBookPackage,
  clearGlobalAddressAlias,
  getGlobalAddressAlias,
  globalAddressBookDownloadName,
  globalAddressBookPackageToJson,
  hasGlobalAddressAlias,
  listGlobalAddressAliases,
  MAX_GLOBAL_ADDRESS_ALIASES,
  parseGlobalAddressBookPackage,
  replaceGlobalAddressAliases,
  setGlobalAddressAlias,
} from '../lib/solana/global-alias-storage'
import {
  annotationDownloadName,
  annotationPackageToJson,
  annotationWireText,
  buildAnnotationPackage,
  parseAnnotationJson,
} from '../lib/solana/annotation-share'
import { solscanAccountUrl, solscanTxUrl } from '../lib/solana/solscan'
import { fetchWireBySignature } from '../lib/solana/fetch-tx'
import { looksLikeSignature } from '../lib/solana/signature'
import {
  getCachedWireForSignature,
  hasCachedWireForSignature,
  rememberSignatureWire,
} from '../lib/solana/signature-wire-cache'
import { RawCpiByteBar } from './RawCpiByteBar'
import { bindingColor } from '../lib/ifx/binding-color'
import {
  buildBindingRefIndex,
  refsForDef,
  type BindingLoc,
} from '../lib/ifx/binding-refs'
import { listRawCpiPatchMaps } from '../lib/ifx/decode-l1'
import {
  splitExprGlossaryTokens,
  type GlossaryEntry,
} from '../lib/ifx/glossary'
import {
  aliasKey,
  bindingByteSizeAt,
  collectFrameViews,
  type FrameView,
} from '../lib/ifx/frame-bindings'
import {
  assertFrameOmitted,
  isAssertLikeIx,
} from '../lib/ifx/assert-frame'
import {
  inferFrameWriteGates,
  ixHasWriteAuthority,
  type FramePrivacy,
  type FrameWriteGateInfo,
} from '../lib/ifx/frame-write-gate'

const DATA_ENCODINGS: DataEncoding[] = ['hex', 'base58', 'base64']
const AUTO_DECODE_MS = 280

/**
 * Prefer decoded wire in the textarea once available.
 * Do not override a wire the user is editing — only replace signature placeholders.
 */
function slotDisplayWire(
  slotText: string,
  result: SlotExploreResult | undefined,
): string {
  const wire = result?.wire?.trim()
  if (wire && looksLikeSignature(slotText.trim())) return wire
  return slotText
}

export function ExplorerWorkspace() {
  const { t, lang } = useApp()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const inputId = useId()
  const rpcId = useId()
  const sigRpcId = useId()
  const abortRef = useRef<AbortController | null>(null)
  const decodeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const ingressRef = useRef<HTMLFormElement | null>(null)
  const importFileRef = useRef<HTMLInputElement | null>(null)
  /** Serialized filled ingress list last applied from the URL. */
  const bootstrappedUrlRef = useRef<string | null>(null)

  const [slots, setSlots] = useState<string[]>(() => {
    const fromLoc = coerceStoredSlots(explorerIngressListFromLocation())
    if (fromLoc.length > 0) return fromLoc
    const stored = getStoredWires()
    return stored.length > 0 ? stored : ['']
  })
  /** Per-slot: only 'signature' may appear as hash in the shareable URL. */
  // Written only via commitSlotOrigins (eager) so decode/URL never see a stale ref.
  const slotOriginsRef = useRef<SlotUrlOrigin[]>(['wire'])
  const [, setSlotOrigins] = useState<SlotUrlOrigin[]>(() => {
    const fromLoc = coerceStoredSlots(explorerIngressListFromLocation())
    const initial: SlotUrlOrigin[] =
      fromLoc.length > 0
        ? fromLoc.map(slotUrlOriginForIngress)
        : (() => {
            const stored = getStoredWires()
            return stored.length > 0
              ? stored.map(slotUrlOriginForIngress)
              : ['wire']
          })()
    slotOriginsRef.current = initial
    return initial
  })
  const [rpcDraft, setRpcDraft] = useState(() => getStoredRpcUrl())
  const [session, setSession] = useState<ContinuationSession | null>(null)
  const [slotResults, setSlotResults] = useState<SlotExploreResult[]>([])
  const [error, setError] = useState<string | null>(null)
  const [rpcError, setRpcError] = useState<string | null>(null)
  const [sigFetchError, setSigFetchError] = useState<string | null>(null)
  const [urlTooLong, setUrlTooLong] = useState(false)
  const [resolving, setResolving] = useState(false)
  const [fetchingSig, setFetchingSig] = useState(false)
  const [ingressExpanded, setIngressExpanded] = useState(true)
  const [aliasEpoch, setAliasEpoch] = useState(0)
  const [globalAliasOpen, setGlobalAliasOpen] = useState(false)
  const [rpcSettingsOpen, setRpcSettingsOpen] = useState(false)
  const [continuationHelpOpen, setContinuationHelpOpen] = useState(false)

  const syncExplorerUrl = useCallback(
    (segments: string[]) => {
      const filled = segments.map((s) => s.trim()).filter(Boolean)
      bootstrappedUrlRef.current = filled.join('\0')
      const current = explorerIngressListFromPathname(location.pathname)
      const needsQueryStrip = hasExplorerSearchIngress(searchParams)
      if (sameIngressList(filled, current) && !needsQueryStrip) {
        setUrlTooLong(false)
        return
      }
      const { path, tooLong } = explorerPathFromIngresses(filled)
      if (tooLong) {
        setUrlTooLong(true)
        return
      }
      setUrlTooLong(false)
      navigate(path, { replace: true })
    },
    [location.pathname, navigate, searchParams],
  )

  const clearResult = useCallback(() => {
    setSession(null)
    setSlotResults([])
    setError(null)
    setRpcError(null)
    setSigFetchError(null)
    setUrlTooLong(false)
    setIngressExpanded(true)
  }, [])

  const commitSlotOrigins = useCallback((next: SlotUrlOrigin[]) => {
    slotOriginsRef.current = next
    setSlotOrigins(next)
  }, [])

  const applySlotDecode = useCallback(
    (results: SlotExploreResult[], opts?: { collapse?: boolean }) => {
      const deduped = dedupeSlotResults(results, t.duplicateTxWarn)
      setSlotResults(deduped)
      // Prefer wire in the paste boxes once decoded — URL may still use signatures.
      setSlots((prev) => {
        let changed = false
        const next = prev.map((text, i) => {
          const wire = deduped[i]?.wire?.trim()
          if (!wire) return text
          if (looksLikeSignature(text.trim())) {
            changed = true
            return wire
          }
          return text
        })
        return changed ? next : prev
      })
      const merged = mergeContinuationSession(deduped)
      setSession(
        merged.decodedCount > 0 || deduped.some((r) => r.error)
          ? merged
          : null,
      )
      const firstError = deduped.find((r) => r.error)?.error ?? null
      setError(firstError)
      setSigFetchError(null)
      if (opts?.collapse !== false && merged.decodedCount > 0) {
        setIngressExpanded(false)
      }
      const persistSlots: string[] = []
      for (const r of deduped) {
        const wire = r.wire?.trim()
        const ingress = r.ingress.trim()
        const text = wire || ingress
        if (text) persistSlots.push(text)
        if (!wire || !r.explored) continue
        if (r.explored.signature) rememberSignatureWire(r.explored.signature, wire)
      }
      if (persistSlots.length > 0) {
        setStoredWires(persistSlots)
        if (deduped.some((r) => r.wire?.trim() && r.explored)) {
          rememberDecodedWires(persistSlots)
        }
      }
      // Keep every non-empty slot in the shareable URL — including pending
      // signatures and decode errors — so a partial decode cannot shrink the
      // session down to “Tx 2 only”. Hash only when the slot was entered as a
      // chain signature; offline wire always serializes as base58.
      const origins = slotOriginsRef.current
      const urlSegs = deduped
        .map((r, i) => {
          if (!r.ingress.trim() && !r.wire?.trim()) return null
          return urlSegmentForSlot(r, {
            fromChainSignature: origins[i] === 'signature',
          })
        })
        .filter((s): s is string => Boolean(s))
      syncExplorerUrl(urlSegs)
    },
    [syncExplorerUrl, t.duplicateTxWarn],
  )

  const resolveAltsForSession = useCallback(
    async (
      results: SlotExploreResult[],
      rpc: string,
      opts?: { collapse?: boolean },
    ) => {
      const rpcUrl = rpc.trim()
      if (!rpcUrl) return
      abortRef.current?.abort()
      const ac = new AbortController()
      abortRef.current = ac
      setStoredRpcUrl(rpcUrl)
      setResolving(true)
      setRpcError(null)
      try {
        const next = [...results]
        for (let i = 0; i < next.length; i++) {
          const slot = next[i]!
          if (!slot.wire || !slot.explored?.needsAltRpc) continue
          const explored = await resolveSlotAlts(slot.wire, rpcUrl, ac.signal)
          if (ac.signal.aborted) return
          next[i] = { ...slot, explored, error: null, needsSigRpc: false }
        }
        if (!ac.signal.aborted) applySlotDecode(next, opts)
      } catch (e) {
        if (ac.signal.aborted) return
        if (e instanceof Error) setRpcError(e.message)
        else setRpcError(t.errorGeneric)
      } finally {
        if (!ac.signal.aborted) setResolving(false)
      }
    },
    [applySlotDecode, t],
  )

  const loadSlots = useCallback(
    (
      nextSlots: string[],
      rpcHint?: string,
      opts?: { collapse?: boolean },
    ) => {
      const results = nextSlots.map((s) => exploreSlot(s))
      const anyFilled = results.some((r) => r.ingress.trim())
      if (!anyFilled) {
        clearResult()
        syncExplorerUrl([])
        return results
      }
      applySlotDecode(results, opts)
      const rpc = (rpcHint ?? rpcDraft).trim()
      if (rpc && results.some((r) => r.explored?.needsAltRpc)) {
        void resolveAltsForSession(results, rpc, opts)
      }
      return results
    },
    [
      applySlotDecode,
      clearResult,
      resolveAltsForSession,
      rpcDraft,
      syncExplorerUrl,
    ],
  )

  /**
   * Resolve every signature slot to wire (cache first, then RPC), then decode.
   * Deep links like `/explorer/sigA/sigB` used to fetch only the first pending
   * signature — a cached later slot would show as “Tx 2” alone.
   */
  const fetchPendingSignatureSlots = useCallback(
    async (
      slotTexts: string[],
      rpcOverride?: string,
      opts?: { collapse?: boolean },
    ) => {
      const rpc = (rpcOverride ?? rpcDraft).trim()
      if (!rpc) return

      abortRef.current?.abort()
      const ac = new AbortController()
      abortRef.current = ac
      setStoredRpcUrl(rpc)
      setFetchingSig(true)
      setSigFetchError(null)
      setError(null)

      try {
        const current = slotTexts.map((s) => s)
        let lastError: string | null = null

        for (let i = 0; i < current.length; i++) {
          if (ac.signal.aborted) return
          const ingress = current[i]!.trim()
          if (!ingress || !looksLikeSignature(ingress)) continue

          const cached = getCachedWireForSignature(ingress)
          if (cached) {
            current[i] = cached
            continue
          }

          try {
            const { signature, wireBase64 } = await fetchWireBySignature(
              ingress,
              rpc,
              ac.signal,
            )
            if (ac.signal.aborted) return
            rememberSignatureWire(String(signature), wireBase64)
            current[i] = wireBase64
          } catch (e) {
            lastError =
              e instanceof Error ? e.message : t.errorGeneric
          }
        }

        if (ac.signal.aborted) return
        if (lastError) setSigFetchError(lastError)
        setSlots(current.length > 0 ? current : [''])
        const filled = current.map((s) => s.trim()).filter(Boolean)
        if (filled.length > 0) setStoredWires(filled)
        const results = loadSlots(current, rpc, opts)
        // A later cached tx must not leave earlier failed/pending signatures stuck
        // with no retry UI once something else has already decoded.
        const stillPending = results.some(
          (r) =>
            r.needsSigRpc &&
            looksLikeSignature(r.ingress) &&
            !hasCachedWireForSignature(r.ingress),
        )
        if (stillPending && !ac.signal.aborted) {
          // Surface the RPC panel; do not recurse fetches forever here.
          setIngressExpanded(true)
        }
      } catch (e) {
        if (ac.signal.aborted) return
        if (e instanceof Error) setSigFetchError(e.message)
        else setSigFetchError(t.errorGeneric)
      } finally {
        if (!ac.signal.aborted) setFetchingSig(false)
      }
    },
    [loadSlots, rpcDraft, t],
  )

  const run = useCallback(
    (nextSlots: string[], opts?: { collapse?: boolean }) => {
      const normalized =
        nextSlots.length === 0 ? [''] : nextSlots.map((s) => s)
      const results = loadSlots(normalized, undefined, opts)
      const needsSigFetch = results.some((r) => r.needsSigRpc)
      if (needsSigFetch) {
        setIngressExpanded(true)
        const rpc = rpcDraft.trim() || getStoredRpcUrl().trim()
        const origins = slotOriginsRef.current
        syncExplorerUrl(
          results
            .map((r, i) =>
              urlSegmentForSlot(r, {
                fromChainSignature: origins[i] === 'signature',
              }),
            )
            .filter((s): s is string => Boolean(s)),
        )
        if (rpc) void fetchPendingSignatureSlots(normalized, rpc, opts)
      }
    },
    [fetchPendingSignatureSlots, loadSlots, rpcDraft, syncExplorerUrl],
  )

  const scheduleRun = useCallback(
    (
      nextSlots: string[],
      immediate = false,
      opts?: { collapse?: boolean },
    ) => {
      if (decodeTimer.current) {
        clearTimeout(decodeTimer.current)
        decodeTimer.current = null
      }
      const any = nextSlots.some((s) => s.trim())
      if (!any) {
        clearResult()
        syncExplorerUrl([])
        return
      }
      if (immediate) {
        run(nextSlots, opts)
        return
      }
      decodeTimer.current = setTimeout(() => {
        decodeTimer.current = null
        run(nextSlots, opts)
      }, AUTO_DECODE_MS)
    },
    [clearResult, run, syncExplorerUrl],
  )

  const routeIngresses = useMemo(
    () => explorerIngressListFromPathname(location.pathname),
    [location.pathname],
  )
  const searchKey = searchParams.toString()

  useEffect(() => {
    const fromQuery = explorerIngressFromSearchParams(searchParams)
    if (fromQuery) {
      const key = fromQuery
      if (bootstrappedUrlRef.current !== key) {
        bootstrappedUrlRef.current = key
        setSlots([fromQuery])
        commitSlotOrigins([slotUrlOriginForIngress(fromQuery)])
        setStoredWires([fromQuery])
        run([fromQuery])
      } else {
        navigate(explorerPath(fromQuery), { replace: true })
      }
      return
    }

    if (routeIngresses.length > 0) {
      const healed = coerceStoredSlots(routeIngresses)
      const key = healed.join('\0')
      if (bootstrappedUrlRef.current === key) return
      bootstrappedUrlRef.current = key
      setSlots(healed)
      commitSlotOrigins(healed.map(slotUrlOriginForIngress))
      setStoredWires(healed)
      run(healed)
      return
    }

    if (bootstrappedUrlRef.current !== null) return
    bootstrappedUrlRef.current = ''
    const stored = getStoredWires()
    if (stored.length > 0) {
      setSlots(stored)
      commitSlotOrigins(stored.map(slotUrlOriginForIngress))
      run(stored)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeIngresses.join('\0'), searchKey])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (decodeTimer.current) clearTimeout(decodeTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!session || !ingressExpanded) return
    function onPointerDown(e: PointerEvent) {
      const root = ingressRef.current
      if (!root) return
      const target = e.target
      if (!(target instanceof Node)) return
      if (root.contains(target)) return
      setIngressExpanded(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [session, ingressExpanded])

  const resolveAlts = useCallback(async () => {
    const rpc = rpcDraft.trim()
    if (!rpc || slotResults.length === 0) return
    await resolveAltsForSession(slotResults, rpc)
  }, [resolveAltsForSession, rpcDraft, slotResults])

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    const needsSigFetch = slots.some(
      (s) =>
        looksLikeSignature(s.trim()) && !hasCachedWireForSignature(s.trim()),
    )
    if (needsSigFetch) {
      // Ensure signature-looking slots are marked chain-origin before URL sync.
      const origins = slots.map((s, i) =>
        looksLikeSignature(s.trim())
          ? ('signature' as const)
          : (slotOriginsRef.current[i] ?? slotUrlOriginForIngress(s)),
      )
      commitSlotOrigins(origins)
      syncExplorerUrl(
        slots
          .map((s, i) => {
            const trimmed = s.trim()
            if (!trimmed) return null
            // Pending chain hashes stay as hash; everything else as base58 wire.
            if (origins[i] === 'signature' && looksLikeSignature(trimmed)) {
              return trimmed
            }
            return wireAsBase58(trimmed) ?? trimmed
          })
          .filter((s): s is string => Boolean(s)),
      )
      const rpc = rpcDraft.trim() || getStoredRpcUrl().trim()
      if (rpc) void fetchPendingSignatureSlots(slots, rpc, { collapse: false })
      else scheduleRun(slots, true, { collapse: false })
      return
    }
    scheduleRun(slots, true)
  }

  function onClear() {
    abortRef.current?.abort()
    if (decodeTimer.current) {
      clearTimeout(decodeTimer.current)
      decodeTimer.current = null
    }
    clearStoredWire()
    setSlots([''])
    commitSlotOrigins(['wire'])
    clearResult()
    setResolving(false)
    setFetchingSig(false)
    syncExplorerUrl([])
  }

  function onSlotChange(index: number, value: string) {
    const origins = [...slotOriginsRef.current]
    while (origins.length <= index) origins.push('wire')
    origins[index] = slotUrlOriginForIngress(value)
    commitSlotOrigins(origins)
    setSlots((prev) => {
      const next = [...prev]
      next[index] = value
      setStoredWires(next)
      // Keep the paste area open while editing slots / filling continuations.
      scheduleRun(next, false, { collapse: false })
      return next
    })
  }

  function onAddContinuation() {
    setSlots((prev) => {
      if (prev.length > 0 && !prev[prev.length - 1]!.trim()) return prev
      const next = [...prev, '']
      commitSlotOrigins([...slotOriginsRef.current, 'wire'])
      setIngressExpanded(true)
      return next
    })
  }

  function onRemoveContinuation() {
    setSlots((prev) => {
      if (prev.length <= 1) return prev
      const next = prev.slice(0, -1)
      const origins = slotOriginsRef.current
      commitSlotOrigins(
        origins.length <= 1 ? ['wire'] : origins.slice(0, -1),
      )
      setIngressExpanded(true)
      setStoredWires(next)
      scheduleRun(next, true, { collapse: false })
      return next.length ? next : ['']
    })
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      scheduleRun(slots, true)
    }
  }

  const importTargetSlotRef = useRef(0)

  function onExportAnnotationForSlot(slotIndex: number) {
    try {
      const wire =
        slotResults[slotIndex]?.wire?.trim() ||
        slotDisplayWire(slots[slotIndex] ?? '', slotResults[slotIndex]) ||
        ''
      const pkg = buildAnnotationPackage(wire)
      const blob = new Blob([annotationPackageToJson(pkg)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = annotationDownloadName(pkg)
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError(e instanceof Error ? e.message : t.annotationImportError)
    }
  }

  async function onImportAnnotationFile(file: File) {
    try {
      const text = await file.text()
      const pkg = parseAnnotationJson(text)
      const wire = annotationWireText(pkg)
      mergeStoredAliases(wire, pkg.aliases)
      const target = importTargetSlotRef.current
      const origins = [...slotOriginsRef.current]
      while (origins.length <= target) origins.push('wire')
      origins[target] = 'wire'
      commitSlotOrigins(origins)
      setSlots((prev) => {
        const next = [...prev]
        while (next.length <= target) next.push('')
        next[target] = wire
        setStoredWires(next)
        scheduleRun(next, true, { collapse: false })
        return next
      })
      setAliasEpoch((n) => n + 1)
      setError(null)
      setRpcError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : t.annotationImportError)
    }
  }

  function onClearSlot(slotIndex: number) {
    if (slots.length <= 1) {
      onClear()
      return
    }
    const origins = [...slotOriginsRef.current]
    while (origins.length <= slotIndex) origins.push('wire')
    origins[slotIndex] = 'wire'
    commitSlotOrigins(origins)
    setSlots((prev) => {
      const next = [...prev]
      next[slotIndex] = ''
      setStoredWires(next)
      scheduleRun(next, true, { collapse: false })
      return next
    })
    setIngressExpanded(true)
  }

  const showAltRpc = Boolean(session?.needsAltRpc)
  const filledSlots = slots.filter((s) => s.trim())
  const primaryWire =
    slotResults.find((r) => r.wire?.trim())?.wire?.trim() ??
    slotDisplayWire(slots[0] ?? '', slotResults[0]) ??
    ''
  // Keep offering signature fetch while any slot still needs RPC — even if a
  // later continuation already decoded (deep links used to hide this panel).
  const showSigRpc = slotResults.some((r) => r.needsSigRpc)
  const hasInput = filledSlots.length > 0
  const canCollapseIngress = Boolean(session?.decodedCount)
  const ingressCollapsed = canCollapseIngress && !ingressExpanded
  const solscanCluster = /devnet/i.test(rpcDraft)
    ? 'devnet'
    : /testnet/i.test(rpcDraft)
      ? 'testnet'
      : undefined

  const docsBundlesHref = lang === 'zh' ? '/zh/docs/bundles' : '/docs/bundles'
  const lastSlotIndex = slots.length - 1
  const canRemoveContinuation = slots.length > 1
  const aliasWireKey = session?.aliasBagKey || primaryWire

  return (
    <div className="workspace">
      <form
        ref={ingressRef}
        className={['ingress', ingressCollapsed ? 'is-collapsed' : ''].join(
          ' ',
        )}
        onSubmit={onSubmit}
      >
        <input
          ref={importFileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void onImportAnnotationFile(file)
          }}
        />
        {ingressCollapsed ? (
          <button
            type="button"
            className="ingress-preview ingress-preview-stack"
            title={t.expandIngress}
            onClick={() => setIngressExpanded(true)}
          >
            {slots.map((slot, index) => {
              const wire =
                slotDisplayWire(slot, slotResults[index]) || slot.trim()
              if (!wire) return null
              return (
                <code
                  key={index}
                  className="ingress-preview-wire"
                  aria-label={t.inputLabel}
                >
                  {slots.length > 1 ? (
                    <span className="ingress-preview-tx">
                      {t.continuationTxLabel(index + 1)}
                    </span>
                  ) : null}
                  <span className="ingress-preview-head">
                    {wire.slice(0, 14)}
                  </span>
                  <span className="ingress-preview-mid" aria-hidden="true" />
                  {wire.length > 28 ? (
                    <span className="ingress-preview-tail">
                      {wire.slice(-14)}
                    </span>
                  ) : null}
                </code>
              )
            })}
          </button>
        ) : (
          <>
            {slots.map((slot, index) => {
              const isLast = index === lastSlotIndex
              const result = slotResults[index]
              const display = slotDisplayWire(slot, result) || slot
              const signature =
                result?.explored?.signature ??
                (looksLikeSignature(slot.trim()) ? slot.trim() : null)
              let bytes: Uint8Array | null = null
              const wireForCopy = result?.wire?.trim() || display.trim()
              if (
                wireForCopy &&
                !looksLikeSignature(wireForCopy)
              ) {
                try {
                  bytes = decodeWireInput(wireForCopy).bytes
                } catch {
                  bytes = null
                }
              }
              const canExport = Boolean(
                result?.explored ||
                  (wireForCopy && !looksLikeSignature(wireForCopy)),
              )
              return (
                <div key={index} className="ingress-slot">
                  {slots.length > 1 ? (
                    <div className="ingress-slot-title">
                      {t.continuationTxLabel(index + 1)}
                    </div>
                  ) : null}
                  <div className="ingress-head">
                    <div className="ingress-head-start">
                      <label
                        className="field-label"
                        htmlFor={index === 0 ? inputId : undefined}
                      >
                        {t.inputLabel}
                      </label>
                      {bytes ? <CopyBytesButtons bytes={bytes} /> : null}
                    </div>
                    <div className="ingress-head-actions">
                      <div className="ingress-action-group">
                        <button
                          type="button"
                          className="ghost tiny"
                          title={t.rpcSettingsTitle}
                          onClick={() => setRpcSettingsOpen(true)}
                        >
                          {t.rpcSettings}
                        </button>
                        <button
                          type="button"
                          className="ghost tiny"
                          title={t.globalAliasManagerTitle}
                          onClick={() => setGlobalAliasOpen(true)}
                        >
                          {t.globalAliasManager}
                        </button>
                      </div>
                      <span className="ingress-action-sep" aria-hidden="true" />
                      <div className="ingress-action-group">
                        <button
                          type="button"
                          className="ghost tiny"
                          title={t.annotationImportTitle}
                          onClick={() => {
                            importTargetSlotRef.current = index
                            importFileRef.current?.click()
                          }}
                        >
                          {t.annotationImport}
                        </button>
                        {canExport && (
                          <button
                            type="button"
                            className="ghost tiny"
                            title={t.annotationExportTitle}
                            onClick={() => onExportAnnotationForSlot(index)}
                          >
                            {t.annotationExport}
                          </button>
                        )}
                      </div>
                      <span className="ingress-action-sep" aria-hidden="true" />
                      <div className="ingress-action-group">
                        {canCollapseIngress && (
                          <button
                            type="button"
                            className="ghost tiny"
                            onClick={() => setIngressExpanded((v) => !v)}
                          >
                            {ingressExpanded
                              ? t.collapseIngress
                              : t.expandIngress}
                          </button>
                        )}
                        <button
                          type="button"
                          className="ghost tiny"
                          title={t.clearTitle}
                          disabled={!slot.trim() && !result?.explored}
                          onClick={() => onClearSlot(index)}
                        >
                          {t.clear}
                        </button>
                      </div>
                    </div>
                  </div>
                  {signature ? (
                    <SignatureRow
                      signature={signature}
                      cluster={solscanCluster}
                    />
                  ) : null}
                  <textarea
                    id={index === 0 ? inputId : undefined}
                    className="ingress-input"
                    rows={slots.length > 1 ? 3 : 5}
                    spellCheck={false}
                    placeholder={t.inputPlaceholder}
                    value={display}
                    onChange={(e) => onSlotChange(index, e.target.value)}
                    onKeyDown={onKeyDown}
                  />
                  {isLast && (
                    <div className="ingress-slot-footer">
                      <button
                        type="button"
                        className="ghost tiny"
                        disabled={!slot.trim()}
                        title={
                          slot.trim()
                            ? t.addContinuation
                            : t.addContinuationDisabled
                        }
                        onClick={onAddContinuation}
                      >
                        {t.addContinuation}
                      </button>
                      <button
                        type="button"
                        className="ghost tiny ingress-help-btn"
                        aria-label={t.continuationHelpTitle}
                        title={t.continuationHelpTitle}
                        onClick={() => setContinuationHelpOpen(true)}
                      >
                        ?
                      </button>
                      {canRemoveContinuation && (
                        <button
                          type="button"
                          className="ghost tiny"
                          onClick={onRemoveContinuation}
                        >
                          {t.removeContinuation}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
            <div className="ingress-actions">
              <button
                type="submit"
                className="primary"
                disabled={
                  !hasInput ||
                  fetchingSig ||
                  (showSigRpc && !rpcDraft.trim())
                }
              >
                {showSigRpc
                  ? fetchingSig
                    ? t.sigRpcLoading
                    : t.sigRpcFetch
                  : t.load}
              </button>
              <span className="kbd-hint">⌘/Ctrl + Enter</span>
            </div>
            {!showAltRpc && !showSigRpc && (
              <p className="offline-note">{t.offlineNote}</p>
            )}
          </>
        )}
      </form>

      {continuationHelpOpen && (
        <ContinuationHelpModal
          docsHref={docsBundlesHref}
          onClose={() => setContinuationHelpOpen(false)}
        />
      )}

      {rpcSettingsOpen && (
        <RpcSettingsModal
          value={rpcDraft}
          onSave={(url) => {
            setRpcDraft(url)
            setStoredRpcUrl(url)
          }}
          onClose={() => setRpcSettingsOpen(false)}
        />
      )}

      {globalAliasOpen && (
        <GlobalAliasManagerModal
          onClose={() => setGlobalAliasOpen(false)}
          onSaved={() => {
            setAliasEpoch((n) => n + 1)
            setGlobalAliasOpen(false)
          }}
        />
      )}

      {showSigRpc && (
        <section className="panel sig-rpc-panel" aria-live="polite">
          <h2>{t.sigRpcTitle}</h2>
          <p className="alt-rpc-why">{t.sigRpcWhy}</p>
          <div className="alt-rpc-row">
            <label htmlFor={sigRpcId}>{t.rpcLabel}</label>
            <input
              id={sigRpcId}
              className="rpc-input"
              value={rpcDraft}
              onChange={(e) => {
                setRpcDraft(e.target.value)
                setStoredRpcUrl(e.target.value)
              }}
              spellCheck={false}
              placeholder="https://…"
              disabled={fetchingSig}
            />
            <button
              type="button"
              className="primary"
              disabled={fetchingSig || !rpcDraft.trim()}
              onClick={() => {
                if (!slotResults.some((r) => r.needsSigRpc)) return
                void fetchPendingSignatureSlots(slots, rpcDraft, {
                  collapse: false,
                })
              }}
            >
              {fetchingSig ? t.sigRpcLoading : t.sigRpcFetch}
            </button>
          </div>
          {sigFetchError && (
            <p className="alt-rpc-error" role="alert">
              {sigFetchError}
            </p>
          )}
        </section>
      )}

      {urlTooLong && (
        <div className="banner error" role="status">
          <p>{t.urlTooLongWarn}</p>
        </div>
      )}

      {error && (
        <div className="banner error" role="alert">
          <p>{error}</p>
          <p className="banner-hint">{t.tryWire}</p>
        </div>
      )}

      {!session?.decodedCount && !error && !showSigRpc && <EmptyState />}

      {session && session.decodedCount > 0 && (
        <div className="result-grid">
          {session.txs.length > 1 && (
            <div className="session-banner" role="status">
              {t.continuationSession(
                session.txs.filter((tx) => tx.explored).length,
              )}
            </div>
          )}

          <div className="packet-column">
            {session.txs.map((tx, i) => {
              if (tx.explored) {
                return (
                  <PacketPanel
                    key={`pkt-${i}`}
                    result={tx.explored}
                    heading={
                      session.txs.length > 1
                        ? t.continuationTxLabel(i + 1)
                        : undefined
                    }
                  />
                )
              }
              if (session.txs.length > 1 && tx.ingress.trim()) {
                return (
                  <section
                    key={`pkt-pending-${i}`}
                    className="panel packet-panel packet-panel-pending"
                    role="status"
                  >
                    <h2>
                      {t.continuationTxLabel(i + 1)} · {t.packet}
                    </h2>
                    <p className="muted">
                      {tx.error
                        ? tx.error
                        : slotResults[i]?.needsSigRpc
                          ? t.sigRpcWhy
                          : t.loading}
                    </p>
                  </section>
                )
              }
              return null
            })}
          </div>

          {showAltRpc && (
            <section className="panel alt-rpc-panel" aria-live="polite">
              <h2>{t.altRpcTitle}</h2>
              <p className="alt-rpc-why">{t.altRpcWhy}</p>
              <div className="alt-rpc-row">
                <label htmlFor={rpcId}>{t.rpcLabel}</label>
                <input
                  id={rpcId}
                  className="rpc-input"
                  value={rpcDraft}
                  onChange={(e) => {
                    setRpcDraft(e.target.value)
                    setStoredRpcUrl(e.target.value)
                  }}
                  spellCheck={false}
                  placeholder="https://…"
                  disabled={resolving}
                />
                <button
                  type="button"
                  className="primary"
                  disabled={resolving || !rpcDraft.trim()}
                  onClick={() => void resolveAlts()}
                >
                  {resolving ? t.altRpcLoading : t.altRpcResolve}
                </button>
              </div>
              {rpcError && (
                <p className="alt-rpc-error" role="alert">
                  {rpcError}
                </p>
              )}
            </section>
          )}

          {session.altResolved && session.instructions.length > 0 && (
            <InstructionList
              instructions={session.instructions}
              wireKey={aliasWireKey}
              aliasEpoch={aliasEpoch}
              txCount={session.txs.filter((tx) => tx.explored?.altResolved).length}
            />
          )}

          {showAltRpc && (
            <p className="decoder-note">{t.altRpcPendingNote}</p>
          )}
          {!showAltRpc && session.txs[0]?.explored && (
            <p className="decoder-note">
              {session.txs[0].explored.decoderNote}
            </p>
          )}
        </div>
      )}
    </div>
  )
}


function EmptyState() {
  const { t } = useApp()
  return (
    <section className="empty">
      <h2>{t.emptyTitle}</h2>
      <p>{t.emptyBody}</p>
    </section>
  )
}

function SignatureRow({
  signature,
  cluster,
}: {
  signature: string
  cluster?: string
}) {
  const { t } = useApp()
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  async function copySig() {
    try {
      await navigator.clipboard.writeText(signature)
      setCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1200)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="tx-signature-row">
      <span className="tx-signature-label">{t.txSignature}</span>
      <code className="tx-signature-value" title={signature}>
        {shortenAddress(signature, 8, 8)}
      </code>
      <button
        type="button"
        className="ghost tiny"
        title={t.txSignatureCopy}
        onClick={() => void copySig()}
      >
        {copied ? t.addressCopied : t.addressCopy}
      </button>
      <a
        className="ghost tiny tx-signature-solscan"
        href={solscanTxUrl(signature, cluster)}
        target="_blank"
        rel="noopener noreferrer"
        title={t.txSignatureOpenSolscan}
      >
        Solscan
      </a>
    </div>
  )
}

function CopyBytesButtons({ bytes }: { bytes: Uint8Array }) {
  const { t } = useApp()
  const [copied, setCopied] = useState<DataEncoding | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  async function copy(enc: DataEncoding) {
    const text = formatBytes(bytes, enc)
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(enc)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(null), 1200)
    } catch {
      /* ignore */
    }
  }

  if (bytes.byteLength === 0) return null

  return (
    <div className="copy-bytes" role="group" aria-label={t.copyAs}>
      <span className="copy-bytes-label">{t.copyAs}</span>
      {DATA_ENCODINGS.map((enc) => (
        <button
          key={enc}
          type="button"
          className={[
            'ghost tiny copy-bytes-btn',
            copied === enc ? 'is-copied' : '',
          ].join(' ')}
          title={t.copyFormat(enc)}
          onClick={() => void copy(enc)}
        >
          {copied === enc ? t.addressCopied : enc}
        </button>
      ))}
    </div>
  )
}

function MetaRow({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div className="meta-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

function ContinuationHelpModal({
  docsHref,
  onClose,
}: {
  docsHref: string
  onClose: () => void
}) {
  const { t } = useApp()
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="refs-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="refs-modal continuation-help-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="continuation-help-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="refs-modal-head">
          <h3 id="continuation-help-title">{t.continuationHelpTitle}</h3>
          <button type="button" className="ghost tiny" onClick={onClose}>
            {t.continuationHelpClose}
          </button>
        </div>
        <div className="continuation-help-body">
          <p>{t.continuationHelpBody1}</p>
          <p>{t.continuationHelpBody2}</p>
          <p>{t.continuationHelpBody3}</p>
          <p>
            <Link to={docsHref}>{t.continuationHelpDocs}</Link>
          </p>
        </div>
      </div>
    </div>
  )
}

function PacketPanel({
  result,
  heading,
}: {
  result: ExploredTransaction
  heading?: string
}) {
  const { t } = useApp()
  const { packet } = result
  const versionLabel =
    packet.version === 'legacy' ? 'legacy' : `v${packet.version}`
  const v1 = packet.v1Header

  return (
    <section className="panel packet-panel">
      <h2>{heading ? `${heading} · ${t.packet}` : t.packet}</h2>
      <dl className="meta-grid">
        <MetaRow label={t.version}>
          <span className={`ver-pill ver-${versionLabel}`}>{versionLabel}</span>
        </MetaRow>
        <MetaRow label={t.encoding}>
          <code>{result.encoding}</code>
        </MetaRow>
        <MetaRow label={t.wireBytes}>
          <code>{packet.wireBytes.toLocaleString()} B</code>
        </MetaRow>
        <MetaRow label={t.messageBytes}>
          <code>
            {packet.messageBytes
              ? `${packet.messageBytes.toLocaleString()} B`
              : '—'}
          </code>
        </MetaRow>
        <MetaRow label={t.staticAccounts}>
          <code>{packet.staticAccountCount}</code>
        </MetaRow>
        <MetaRow label={t.packetInstructionCount}>
          <code>{packet.instructionCount}</code>
        </MetaRow>
        <MetaRow label={t.lookupTables}>
          {packet.altCount === 0 ? (
            <span className="muted">—</span>
          ) : (
            <div className="meta-stack">
              <div className="meta-stack-head">
                <code>{packet.altCount}</code>
                {result.needsAltRpc && (
                  <span className="meta-tag is-warn">{t.altUnresolved}</span>
                )}
                {result.altResolved && (
                  <span className="meta-tag is-ok">{t.altResolved}</span>
                )}
              </div>
              <ul className="meta-addr-list">
                {packet.altAddresses.map((a) => (
                  <li key={a}>
                    <code title={a}>{shortenAddress(a, 6, 6)}</code>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </MetaRow>
      </dl>

      {v1 && (
        <>
          <h3 className="meta-section-title">{t.v1Header}</h3>
          <dl className="meta-grid">
            <MetaRow label={t.computeUnitLimit}>
              <code>
                {v1.computeUnitLimit !== undefined
                  ? v1.computeUnitLimit.toLocaleString()
                  : t.valueUnset}
              </code>
            </MetaRow>
            <MetaRow label={t.loadedDataSizeLimit}>
              <code>
                {v1.loadedAccountsDataSizeLimit !== undefined
                  ? `${v1.loadedAccountsDataSizeLimit.toLocaleString()} B`
                  : t.valueUnset}
              </code>
            </MetaRow>
            <MetaRow label={t.heapSize}>
              <code>
                {v1.heapSize !== undefined
                  ? `${v1.heapSize.toLocaleString()} B`
                  : t.valueUnset}
              </code>
            </MetaRow>
            <MetaRow label={t.priorityFee}>
              <code>
                {v1.priorityFeeLamports !== undefined
                  ? `${v1.priorityFeeLamports} lamports`
                  : t.valueUnset}
              </code>
            </MetaRow>
          </dl>
        </>
      )}
    </section>
  )
}

type BindingDef = { ixIndex: number; lineIndex: number }

/** Resolve `$N` to its defining let line as of `fromIxIndex` (frame session aware). */
function resolveBindingDef(
  instructions: ExploredInstruction[],
  fromIxIndex: number,
  bindingIndex: number,
): BindingDef | null {
  const defs = new Map<number, BindingDef>()
  for (const ix of instructions) {
    if (ix.index > fromIxIndex) break
    const kind = ix.l1?.args.kind
    if (kind === 'create_frame' || kind === 'reset_frame') {
      defs.clear()
      continue
    }
    if (
      (kind !== 'let' && kind !== 'let_patched_cpi') ||
      !ix.l1
    ) {
      continue
    }
    for (let lineIndex = 0; lineIndex < ix.l1.lines.length; lineIndex++) {
      const m = /^\$(\d+)\s*←/.exec(ix.l1.lines[lineIndex]!)
      if (!m) continue
      defs.set(Number(m[1]), { ixIndex: ix.index, lineIndex })
    }
  }
  return defs.get(bindingIndex) ?? null
}

function defaultExpanded(_instructions: ExploredInstruction[]): Set<number> {
  return new Set()
}

type RefsModalState = {
  bindingIndex: number
  refs: BindingLoc[]
}

type ExprHelpState = {
  token: string
  entry: GlossaryEntry
}

function InstructionList({
  instructions,
  wireKey,
  aliasEpoch,
  txCount = 1,
}: {
  instructions: Array<ExploredInstruction | SessionInstruction>
  wireKey: string
  aliasEpoch: number
  txCount?: number
}) {
  const { t } = useApp()
  const resultKey = useMemo(
    () =>
      instructions
        .map((ix) => `${ix.index}:${ix.programId}:${ix.dataLen}`)
        .join('|'),
    [instructions],
  )
  const refIndex = useMemo(
    () => buildBindingRefIndex(instructions),
    [instructions],
  )
  const frames = useMemo(
    () => collectFrameViews(instructions),
    [instructions],
  )
  const frameWriteGates = useMemo(
    () => inferFrameWriteGates(instructions),
    [instructions],
  )
  const [expanded, setExpanded] = useState(() => defaultExpanded(instructions))
  const [flashLine, setFlashLine] = useState<BindingDef | null>(null)
  const [refsModal, setRefsModal] = useState<RefsModalState | null>(null)
  const [exprHelp, setExprHelp] = useState<ExprHelpState | null>(null)
  const [renameModal, setRenameModal] = useState<
    | { kind: 'binding'; frame: string; index: number; defIx: number }
    | {
        kind: 'address'
        address: string
        /** Prefer checking “global address book” (e.g. program ids). */
        preferGlobal?: boolean
      }
    | null
  >(null)
  const [clearAllNamesOpen, setClearAllNamesOpen] = useState(false)
  const [aliases, setAliases] = useState<Record<string, string>>(() =>
    getMergedAliases(wireKey),
  )
  const flashLineTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setExpanded(defaultExpanded(instructions))
    setFlashLine(null)
    setRefsModal(null)
    setExprHelp(null)
    setRenameModal(null)
    setClearAllNamesOpen(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultKey])

  useEffect(() => {
    setAliases(getMergedAliases(wireKey))
  }, [wireKey, resultKey, aliasEpoch])

  useLayoutEffect(() => {
    if (!flashLine) return
    if (!expanded.has(flashLine.ixIndex)) return
    document
      .getElementById(`ix-l1-${flashLine.ixIndex}-${flashLine.lineIndex}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [flashLine, expanded])

  useEffect(() => {
    return () => {
      if (flashLineTimer.current) clearTimeout(flashLineTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!refsModal && !exprHelp) return
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') {
        setRefsModal(null)
        setExprHelp(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [refsModal, exprHelp])

  const toggle = useCallback((index: number) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }, [])

  const expandAll = useCallback(() => {
    setExpanded(new Set(instructions.map((ix) => ix.index)))
  }, [instructions])

  const collapseAll = useCallback(() => {
    setExpanded(new Set())
  }, [])

  const focusLine = useCallback((loc: BindingDef) => {
    setRefsModal(null)
    setExpanded((prev) => {
      if (prev.has(loc.ixIndex)) return prev
      const next = new Set(prev)
      next.add(loc.ixIndex)
      return next
    })
    setFlashLine(loc)
    if (flashLineTimer.current) clearTimeout(flashLineTimer.current)
    flashLineTimer.current = setTimeout(() => setFlashLine(null), 1300)
  }, [])

  const focusBinding = useCallback(
    (fromIxIndex: number, bindingIndex: number) => {
      const def = resolveBindingDef(instructions, fromIxIndex, bindingIndex)
      if (!def) return
      focusLine(def)
    },
    [focusLine, instructions],
  )

  const onFindRefs = useCallback(
    (bindingIndex: number, defIx: number, defLine: number) => {
      const refs = refsForDef(refIndex, defIx, defLine)
      if (refs.length === 0) return
      if (refs.length === 1) {
        focusLine(refs[0]!)
        return
      }
      setRefsModal({ bindingIndex, refs })
    },
    [focusLine, refIndex],
  )

  const refreshAliases = useCallback(() => {
    setAliases(getMergedAliases(wireKey))
  }, [wireKey])

  const openRenameBinding = useCallback(
    (frame: string, index: number, defIx: number) => {
      setRenameModal({ kind: 'binding', frame, index, defIx })
    },
    [],
  )

  const openRenameAddress = useCallback(
    (address: string, opts?: { preferGlobal?: boolean }) => {
      setRenameModal({
        kind: 'address',
        address,
        preferGlobal: opts?.preferGlobal,
      })
    },
    [],
  )

  const saveRename = useCallback(
    (key: string, name: string) => {
      setStoredAlias(wireKey, key, name)
      refreshAliases()
      setRenameModal(null)
    },
    [refreshAliases, wireKey],
  )

  const saveAddressRename = useCallback(
    (address: string, name: string, global: boolean) => {
      setStoredAlias(wireKey, address, name)
      if (global) setGlobalAddressAlias(address, name)
      refreshAliases()
      setRenameModal(null)
    },
    [refreshAliases, wireKey],
  )

  const clearAliasKey = useCallback(
    (key: string) => {
      setStoredAlias(wireKey, key, '')
      refreshAliases()
      setRenameModal(null)
    },
    [refreshAliases, wireKey],
  )

  const clearAddressAlias = useCallback(
    (address: string, global: boolean) => {
      setStoredAlias(wireKey, address, '')
      if (global) clearGlobalAddressAlias(address)
      refreshAliases()
      setRenameModal(null)
    },
    [refreshAliases, wireKey],
  )

  /** Quick clear from AddressDisplay: drop local and global. */
  const clearAddressAliasBoth = useCallback(
    (address: string) => {
      clearAddressAlias(address, true)
    },
    [clearAddressAlias],
  )

  const clearBindingName = useCallback(
    (frame: string, index: number) => {
      clearAliasKey(aliasKey(frame, index))
    },
    [clearAliasKey],
  )

  const clearAllBindingNames = useCallback(() => {
    const current = getStoredAliases(wireKey)
    let changed = false
    for (const key of Object.keys(current)) {
      // Binding keys look like `<framePubkey>:<index>`
      if (/:\d+$/.test(key)) {
        setStoredAlias(wireKey, key, '')
        changed = true
      }
    }
    if (!changed && Object.keys(current).length === 0) {
      clearStoredAliases(wireKey)
    }
    refreshAliases()
    setClearAllNamesOpen(false)
  }, [refreshAliases, wireKey])

  const labelFor = useCallback(
    (frame: string | undefined, index: number) => {
      if (!frame) return `$${index}`
      return aliases[aliasKey(frame, index)] || `$${index}`
    },
    [aliases],
  )

  const bindingAliasCount = Object.keys(aliases).filter((k) =>
    /:\d+$/.test(k),
  ).length

  return (
    <div className="instructions-column">
      {frames.length > 0 && (
        <section className="panel frame-panel">
          <div className="panel-head">
            <h2>{t.frameStrip}</h2>
            {bindingAliasCount > 0 && (
              <button
                type="button"
                className="ghost tiny"
                onClick={() => setClearAllNamesOpen(true)}
              >
                {t.frameClearAllNames}
              </button>
            )}
          </div>
          <FrameStrips
            frames={frames}
            frameWriteGates={frameWriteGates}
            aliases={aliases}
            wireKey={wireKey}
            cluster={
              instructions.find((ix) => ix.ifxCluster)?.ifxCluster
            }
            onRename={openRenameBinding}
            onClearName={clearBindingName}
            onRenameAddress={(address) => openRenameAddress(address)}
            onClearAddress={clearAddressAliasBoth}
            onJumpDef={(defIx) => {
              setExpanded((prev) => {
                const next = new Set(prev)
                next.add(defIx)
                return next
              })
              document
                .getElementById(`ix-row-${defIx}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            }}
          />
        </section>
      )}
      <section className="panel timeline-panel">
        <div className="panel-head timeline-toolbar">
          <h2>{t.instructions}</h2>
          <div className="timeline-toolbar-actions">
            <button type="button" className="ghost tiny" onClick={expandAll}>
              {t.expandAll}
            </button>
            <button type="button" className="ghost tiny" onClick={collapseAll}>
              {t.collapseAll}
            </button>
          </div>
        </div>
        <ol className="timeline">
        {instructions.map((ix, listIndex) => {
          const open = expanded.has(ix.index)
          const frameSlot = ix.isIfx ? ifxFrameAccountIndex(ix) : null
          const frameAddr =
            ix.isIfx && frameSlot !== null
              ? ix.accounts[frameSlot]?.address
              : undefined
          const txIndex =
            'txIndex' in ix && typeof ix.txIndex === 'number'
              ? ix.txIndex
              : 0
          const prevTxIndex =
            listIndex > 0 &&
            'txIndex' in instructions[listIndex - 1]! &&
            typeof (instructions[listIndex - 1] as SessionInstruction)
              .txIndex === 'number'
              ? (instructions[listIndex - 1] as SessionInstruction).txIndex
              : 0
          const showTxSep =
            txCount > 1 && (listIndex === 0 || txIndex !== prevTxIndex)
          return (
            <Fragment key={ix.index}>
              {showTxSep && (
                <li className="timeline-tx-sep" aria-hidden="true">
                  {t.continuationTxLabel(txIndex + 1)}
                </li>
              )}
            <li
              id={`ix-row-${ix.index}`}
              className={['timeline-row', open ? 'is-open' : ''].join(' ')}
            >
              <button
                type="button"
                className={[
                  'timeline-item',
                  ix.isIfx
                    ? 'is-ifx'
                    : ix.programShort
                      ? 'is-known'
                      : aliases[ix.programId]
                        ? 'is-aliased'
                        : 'is-other',
                  open ? 'is-expanded' : '',
                ].join(' ')}
                aria-expanded={open}
                onClick={() => toggle(ix.index)}
              >
                <span className="ix-chevron" aria-hidden>
                  {open ? '▾' : '▸'}
                </span>
                <span className="ix-idx">{ix.index}</span>
                <span className="ix-name" title={ix.programId}>
                  {ix.programLabel ??
                    aliases[ix.programId] ??
                    shortenAddress(ix.programId, 5, 4)}
                </span>
                <span className="ix-sum">
                  <BindingColoredText
                    text={ix.summary}
                    labelFor={(n) => labelFor(frameAddr, n)}
                  />
                </span>
              </button>
              {open && (
                <InstructionBody
                  ix={ix}
                  instructions={instructions}
                  hasWriteAuthority={ixHasWriteAuthority(ix, frameWriteGates)}
                  flashLine={
                    flashLine?.ixIndex === ix.index ? flashLine.lineIndex : null
                  }
                  refIndex={refIndex}
                  aliases={aliases}
                  wireKey={wireKey}
                  labelFor={(n) => labelFor(frameAddr, n)}
                  onValueClick={(bindingIndex) =>
                    focusBinding(ix.index, bindingIndex)
                  }
                  onRenameBinding={(bindingIndex) => {
                    if (!frameAddr) return
                    openRenameBinding(frameAddr, bindingIndex, ix.index)
                  }}
                  onFindRefs={onFindRefs}
                  onRenameAddress={openRenameAddress}
                  onClearAddress={clearAddressAliasBoth}
                  onExprClick={(token, entry) => setExprHelp({ token, entry })}
                />
              )}
            </li>
            </Fragment>
          )
        })}
        </ol>
      </section>
      {refsModal && (
        <RefsModal
          bindingIndex={refsModal.bindingIndex}
          refs={refsModal.refs}
          labelFor={(n) => {
            const frame =
              frames.length === 1
                ? frames[0]!.address
                : instructions.find((ix) =>
                    ix.l1?.lines.some((line) => line.includes(`$${n}`)),
                  )?.accounts[0]?.address
            return labelFor(frame, n)
          }}
          onClose={() => setRefsModal(null)}
          onPick={focusLine}
        />
      )}
      {exprHelp && (
        <ExprHelpModal
          token={exprHelp.token}
          entry={exprHelp.entry}
          onClose={() => setExprHelp(null)}
        />
      )}
      {renameModal?.kind === 'binding' && (
        <AliasEditModal
          title={
            <>
              {t.frameRenameTitle}{' '}
              <span style={{ color: bindingColor(renameModal.index) }}>
                ${renameModal.index}
              </span>
            </>
          }
          prompt={t.frameRenamePrompt}
          initialName={
            aliases[aliasKey(renameModal.frame, renameModal.index)] ?? ''
          }
          placeholder={`$${renameModal.index}`}
          meta={shortenAddress(renameModal.frame, 6, 6)}
          metaTitle={renameModal.frame}
          onSave={(name) =>
            saveRename(
              aliasKey(renameModal.frame, renameModal.index),
              name,
            )
          }
          onClear={() =>
            clearBindingName(renameModal.frame, renameModal.index)
          }
          onGoToDef={() => {
            const def = resolveBindingDef(
              instructions,
              renameModal.defIx,
              renameModal.index,
            )
            setRenameModal(null)
            if (def) focusLine(def)
          }}
          onClose={() => setRenameModal(null)}
        />
      )}
      {renameModal?.kind === 'address' && (
        <AliasEditModal
          title={t.addressRenameTitle}
          prompt={t.addressRenamePrompt}
          initialName={
            getStoredAliases(wireKey)[renameModal.address] ??
            getGlobalAddressAlias(renameModal.address) ??
            ''
          }
          placeholder={shortenAddress(renameModal.address, 8, 8)}
          meta={shortenAddress(renameModal.address, 8, 8)}
          metaTitle={renameModal.address}
          globalToggle={{
            defaultChecked:
              Boolean(renameModal.preferGlobal) ||
              hasGlobalAddressAlias(renameModal.address),
            label: t.addressAliasGlobal,
            clearHint: t.addressAliasGlobalClearHint,
          }}
          onSave={(name, opts) =>
            saveAddressRename(
              renameModal.address,
              name,
              Boolean(opts?.global),
            )
          }
          onClear={(opts) =>
            clearAddressAlias(renameModal.address, Boolean(opts?.global))
          }
          onClose={() => setRenameModal(null)}
        />
      )}
      {clearAllNamesOpen && (
        <ConfirmModal
          title={t.frameClearAllNamesConfirmTitle}
          body={t.frameClearAllNamesConfirmBody}
          confirmLabel={t.frameClearAllNamesConfirm}
          cancelLabel={t.frameRenameCancel}
          danger
          onConfirm={clearAllBindingNames}
          onClose={() => setClearAllNamesOpen(false)}
        />
      )}
    </div>
  )
}

function ConfirmModal({
  title,
  body,
  confirmLabel,
  cancelLabel,
  danger,
  onConfirm,
  onClose,
}: {
  title: string
  body: string
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    confirmRef.current?.focus()
  }, [])

  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="refs-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="refs-modal rename-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="refs-modal-head">
          <h3 id="confirm-modal-title">{title}</h3>
          <button type="button" className="ghost tiny" onClick={onClose}>
            {cancelLabel}
          </button>
        </div>
        <div className="rename-modal-body">
          <p className="confirm-modal-body">{body}</p>
          <div className="rename-modal-actions">
            <button type="button" className="ghost" onClick={onClose}>
              {cancelLabel}
            </button>
            <button
              ref={confirmRef}
              type="button"
              className={danger ? 'danger' : 'primary'}
              onClick={onConfirm}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function RpcSettingsModal({
  value,
  onSave,
  onClose,
}: {
  value: string
  onSave: (url: string) => void
  onClose: () => void
}) {
  const { t } = useApp()
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function commit(nextRaw: string) {
    const next = nextRaw.trim() || DEFAULT_RPC_URL
    onSave(next)
    onClose()
  }

  return (
    <div
      className="refs-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="refs-modal rpc-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rpc-settings-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="refs-modal-head">
          <h3 id="rpc-settings-modal-title">{t.rpcSettingsTitle}</h3>
          <button type="button" className="ghost tiny" onClick={onClose}>
            {t.frameRenameCancel}
          </button>
        </div>
        <div className="rpc-settings-modal-body">
          <p className="rpc-settings-why muted">{t.rpcSettingsWhy}</p>
          <div className="rpc-settings-field">
            <label htmlFor={inputId}>{t.rpcLabel}</label>
            <input
              ref={inputRef}
              id={inputId}
              className="rpc-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commit(draft)
                }
              }}
              spellCheck={false}
              autoComplete="off"
              placeholder="https://…"
            />
          </div>
          <div className="rpc-settings-actions">
            <div className="rpc-settings-presets">
              <button
                type="button"
                className="ghost"
                onClick={() => setDraft(DEFAULT_RPC_URL)}
              >
                {t.rpcSettingsReset}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => setDraft(DEVNET_RPC_URL)}
              >
                {t.rpcSettingsDevnet}
              </button>
            </div>
            <div className="rpc-settings-actions-end">
              <button type="button" className="ghost" onClick={onClose}>
                {t.frameRenameCancel}
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => commit(draft)}
              >
                {t.rpcSettingsSave}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

type GlobalAliasDraftRow = {
  id: string
  address: string
  name: string
  createdAt: number
}

function GlobalAliasManagerModal({
  onClose,
  onSaved,
}: {
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useApp()
  const importRef = useRef<HTMLInputElement>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [rows, setRows] = useState<GlobalAliasDraftRow[]>(() =>
    listGlobalAddressAliases().map((e) => ({
      id: `${e.address}:${e.createdAt}`,
      address: e.address,
      name: e.name,
      createdAt: e.createdAt,
    })),
  )

  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function addRow() {
    setRows((prev) => [
      {
        id: `new:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
        address: '',
        name: '',
        createdAt: Date.now(),
      },
      ...prev,
    ])
  }

  function updateRow(
    id: string,
    patch: Partial<Pick<GlobalAliasDraftRow, 'address' | 'name'>>,
  ) {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    )
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((r) => r.id !== id))
  }

  function onExport() {
    const pkg = buildGlobalAddressBookPackage(
      rows.map((r) => ({ address: r.address, name: r.name })),
    )
    const blob = new Blob([globalAddressBookPackageToJson(pkg)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = globalAddressBookDownloadName()
    a.click()
    URL.revokeObjectURL(url)
  }

  async function onImportFile(file: File) {
    setImportError(null)
    try {
      const text = await file.text()
      const pkg = parseGlobalAddressBookPackage(JSON.parse(text))
      const now = Date.now()
      setRows((prev) => {
        const byAddr = new Map(
          prev
            .filter((r) => r.address.trim())
            .map((r) => [r.address.trim(), r] as const),
        )
        for (const e of pkg.entries) {
          const existing = byAddr.get(e.address)
          if (existing) {
            byAddr.set(e.address, { ...existing, name: e.name })
          } else {
            byAddr.set(e.address, {
              id: `import:${e.address}:${now}`,
              address: e.address,
              name: e.name,
              createdAt: now,
            })
          }
        }
        // Keep blank draft rows, then merged filled rows (imports first).
        const blanks = prev.filter((r) => !r.address.trim() && !r.name.trim())
        const importedOrder = pkg.entries
          .map((e) => byAddr.get(e.address)!)
          .filter(Boolean)
        const rest = [...byAddr.values()].filter(
          (r) => !pkg.entries.some((e) => e.address === r.address.trim()),
        )
        return [...blanks, ...importedOrder, ...rest].slice(
          0,
          MAX_GLOBAL_ADDRESS_ALIASES,
        )
      })
    } catch {
      setImportError(t.globalAliasImportError)
    }
  }

  function save() {
    replaceGlobalAddressAliases(
      rows.map((r) => ({
        address: r.address,
        name: r.name,
        createdAt: r.createdAt,
      })),
    )
    onSaved()
  }

  const filledCount = rows.filter(
    (r) => r.address.trim() && r.name.trim(),
  ).length

  return (
    <div
      className="refs-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="refs-modal global-alias-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="global-alias-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="refs-modal-head">
          <h3 id="global-alias-modal-title">{t.globalAliasManagerTitle}</h3>
          <button type="button" className="ghost tiny" onClick={onClose}>
            {t.frameRenameCancel}
          </button>
        </div>
        <div className="global-alias-modal-body">
          <p className="global-alias-hint muted">
            {t.globalAliasManagerHint(
              filledCount,
              MAX_GLOBAL_ADDRESS_ALIASES,
            )}
          </p>
          {importError && (
            <p className="global-alias-hint" role="alert">
              {importError}
            </p>
          )}
          <div className="global-alias-table-wrap">
            {rows.length === 0 ? (
              <p className="global-alias-empty muted">{t.globalAliasEmpty}</p>
            ) : (
              <table className="global-alias-table">
                <thead>
                  <tr>
                    <th scope="col">{t.globalAliasColName}</th>
                    <th scope="col">{t.globalAliasColAddress}</th>
                    <th scope="col">
                      <span className="visually-hidden">
                        {t.globalAliasRemove}
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <input
                          className="global-alias-input"
                          value={row.name}
                          onChange={(e) =>
                            updateRow(row.id, { name: e.target.value })
                          }
                          placeholder={t.globalAliasColName}
                          spellCheck={false}
                        />
                      </td>
                      <td>
                        <input
                          className="global-alias-input is-mono"
                          value={row.address}
                          onChange={(e) =>
                            updateRow(row.id, { address: e.target.value })
                          }
                          placeholder={t.globalAliasColAddress}
                          spellCheck={false}
                          autoComplete="off"
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ghost tiny"
                          title={t.globalAliasRemove}
                          aria-label={t.globalAliasRemove}
                          onClick={() => removeRow(row.id)}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="global-alias-modal-actions">
            <div className="global-alias-modal-actions-start">
              <input
                ref={importRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void onImportFile(file)
                }}
              />
              <button type="button" className="ghost" onClick={addRow}>
                {t.globalAliasAdd}
              </button>
              <button
                type="button"
                className="ghost"
                title={t.globalAliasImportTitle}
                onClick={() => importRef.current?.click()}
              >
                {t.globalAliasImport}
              </button>
              <button
                type="button"
                className="ghost"
                title={t.globalAliasExportTitle}
                onClick={onExport}
              >
                {t.globalAliasExport}
              </button>
            </div>
            <div className="global-alias-modal-actions-end">
              <button type="button" className="ghost" onClick={onClose}>
                {t.frameRenameCancel}
              </button>
              <button type="button" className="primary" onClick={save}>
                {t.globalAliasSave}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function AliasEditModal({
  title,
  prompt,
  initialName,
  placeholder,
  meta,
  metaTitle,
  globalToggle,
  onSave,
  onClear,
  onGoToDef,
  onClose,
}: {
  title: ReactNode
  prompt: string
  initialName: string
  placeholder: string
  meta?: string
  metaTitle?: string
  globalToggle?: {
    defaultChecked: boolean
    label: string
    clearHint: string
  }
  onSave: (name: string, opts?: { global?: boolean }) => void
  onClear: (opts?: { global?: boolean }) => void
  onGoToDef?: () => void
  onClose: () => void
}) {
  const { t } = useApp()
  const [draft, setDraft] = useState(initialName)
  const [globalOn, setGlobalOn] = useState(
    () => globalToggle?.defaultChecked ?? false,
  )
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const globalId = useId()

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function submit(e: FormEvent) {
    e.preventDefault()
    onSave(draft, globalToggle ? { global: globalOn } : undefined)
  }

  const hasName = Boolean(initialName.trim() || draft.trim())

  return (
    <div
      className="refs-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="refs-modal rename-modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="refs-modal-head">
          <h3>{title}</h3>
          <button type="button" className="ghost tiny" onClick={onClose}>
            {t.frameRenameCancel}
          </button>
        </div>
        <form className="rename-modal-body" onSubmit={submit}>
          <label className="rename-modal-label" htmlFor={inputId}>
            {prompt}
          </label>
          <input
            id={inputId}
            ref={inputRef}
            className="rename-modal-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder}
            spellCheck={false}
            autoComplete="off"
          />
          {meta ? (
            <p className="rename-modal-meta muted">
              <code title={metaTitle}>{meta}</code>
            </p>
          ) : null}
          {globalToggle ? (
            <label className="rename-modal-global" htmlFor={globalId}>
              <input
                id={globalId}
                type="checkbox"
                checked={globalOn}
                onChange={(e) => setGlobalOn(e.target.checked)}
              />
              <span>{globalToggle.label}</span>
            </label>
          ) : null}
          <div className="rename-modal-actions">
            {onGoToDef ? (
              <button type="button" className="ghost" onClick={onGoToDef}>
                {t.frameGoToDef}
              </button>
            ) : null}
            <button
              type="button"
              className="ghost"
              disabled={!hasName && !initialName}
              title={
                globalToggle && globalOn
                  ? globalToggle.clearHint
                  : undefined
              }
              onClick={() =>
                onClear(globalToggle ? { global: globalOn } : undefined)
              }
            >
              {t.frameClearName}
            </button>
            <button type="submit" className="primary">
              {t.frameRenameSave}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function AddressDisplay({
  address,
  aliases,
  cluster,
  wireKey,
  onRename,
  onClear,
}: {
  address: string
  aliases: Record<string, string>
  cluster?: string
  /** When set, × only shows for user-owned aliases (not builtin-only). */
  wireKey?: string
  onRename: (address: string) => void
  onClear: (address: string) => void
}) {
  const { t } = useApp()
  const [copied, setCopied] = useState(false)
  const alias = aliases[address]
  const label = alias || address
  const canClear =
    Boolean(alias) &&
    (wireKey ? hasUserAddressAlias(wireKey, address) : true)

  async function copy() {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    } catch {
      /* ignore */
    }
  }

  return (
    <span className="addr-display">
      <a
        className="addr-link break"
        href={solscanAccountUrl(address, cluster)}
        target="_blank"
        rel="noreferrer"
        title={`${t.addressOpenSolscan}\n${address}`}
      >
        {alias ? (
          <>
            <span className="addr-alias">{alias}</span>
            <span className="addr-full muted">{shortenAddress(address, 4, 4)}</span>
          </>
        ) : (
          label
        )}
      </a>
      <button
        type="button"
        className="addr-action"
        title={t.addressAlias}
        onClick={() => onRename(address)}
      >
        {t.addressAlias}
      </button>
      <button
        type="button"
        className="addr-action"
        title={t.addressCopy}
        onClick={() => void copy()}
      >
        {copied ? t.addressCopied : t.addressCopy}
      </button>
      {canClear ? (
        <button
          type="button"
          className="addr-action"
          title={t.frameClearName}
          onClick={() => onClear(address)}
        >
          ×
        </button>
      ) : null}
    </span>
  )
}

function FramePrivacyIcon({
  privacy,
}: {
  privacy: FramePrivacy | undefined
}) {
  const { t } = useApp()
  if (privacy === 'private') {
    return (
      <span
        className="frame-privacy-icon is-private"
        title={t.framePrivateHint}
        aria-label={t.framePrivateHint}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="7.5" width="10" height="6.5" rx="1.6" />
          <path d="M5.25 7.5V5.25a2.75 2.75 0 0 1 5.5 0V7.5" />
        </svg>
      </span>
    )
  }
  if (privacy === 'public') {
    return (
      <span
        className="frame-privacy-icon is-public"
        title={t.framePublicHint}
        aria-label={t.framePublicHint}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="6" />
          <path d="M2.2 8h11.6" />
          <path d="M8 2a8.5 8.5 0 0 1 2.4 6A8.5 8.5 0 0 1 8 14a8.5 8.5 0 0 1-2.4-6A8.5 8.5 0 0 1 8 2Z" />
        </svg>
      </span>
    )
  }
  return <span className="frame-privacy-icon is-unknown" aria-hidden="true" />
}

function FrameStrips({
  frames,
  frameWriteGates,
  aliases,
  wireKey,
  cluster,
  onRename,
  onClearName,
  onRenameAddress,
  onClearAddress,
  onJumpDef,
}: {
  frames: FrameView[]
  frameWriteGates: ReadonlyMap<string, FrameWriteGateInfo>
  aliases: Record<string, string>
  wireKey: string
  cluster?: string
  onRename: (frame: string, index: number, defIx: number) => void
  onClearName: (frame: string, index: number) => void
  onRenameAddress: (address: string) => void
  onClearAddress: (address: string) => void
  onJumpDef: (defIx: number) => void
}) {
  const { t } = useApp()
  const multi = frames.length > 1
  return (
    <div className="frame-strips">
      {frames.map((frame, frameOrd) => (
        <div key={frame.address} className="frame-strip">
          <div className="frame-strip-head">
            {multi ? (
              <span className="frame-strip-ord muted">
                {t.frameStrip} {frameOrd + 1}
              </span>
            ) : (
              <span className="frame-strip-ord muted">{t.frameStrip}</span>
            )}
            <span className="frame-strip-identity">
              <FramePrivacyIcon
                privacy={frameWriteGates.get(frame.address)?.privacy}
              />
              <AddressDisplay
                address={frame.address}
                aliases={aliases}
                wireKey={wireKey}
                cluster={cluster}
                onRename={onRenameAddress}
                onClear={onClearAddress}
              />
            </span>
          </div>
          <div className="frame-strip-vars" role="list">
            {frame.vars.map((v) => {
              const key = aliasKey(frame.address, v.index)
              const name = aliases[key]
              const color = bindingColor(v.index)
              return (
                <div
                  key={v.index}
                  role="listitem"
                  className="frame-var"
                  style={{
                    borderColor: color,
                    background: `color-mix(in srgb, ${color} 16%, transparent)`,
                    color,
                  }}
                >
                  <button
                    type="button"
                    className="frame-var-main"
                    title={`${name ? `${name} · ` : ''}$${v.index} · ${v.ty} · ${v.kind}\n${t.frameRenameTitle}`}
                    onClick={() => onRename(frame.address, v.index, v.defIx)}
                    onDoubleClick={(e) => {
                      e.preventDefault()
                      onJumpDef(v.defIx)
                    }}
                  >
                    <span className="frame-var-id">${v.index}</span>
                    {name ? (
                      <span className="frame-var-name">{name}</span>
                    ) : null}
                    <span className="frame-var-ty">{v.ty}</span>
                  </button>
                  {name ? (
                    <button
                      type="button"
                      className="frame-var-clear"
                      title={t.frameClearName}
                      aria-label={t.frameClearName}
                      onClick={(e) => {
                        e.stopPropagation()
                        onClearName(frame.address, v.index)
                      }}
                    >
                      ×
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

function ExprHelpModal({
  token,
  entry,
  onClose,
}: {
  token: string
  entry: GlossaryEntry
  onClose: () => void
}) {
  const { t, lang } = useApp()
  const summary = lang === 'zh' ? entry.summary.zh : entry.summary.en
  const usage =
    entry.usage && (lang === 'zh' ? entry.usage.zh : entry.usage.en)
  const kindLabel =
    entry.kind === 'let' ? t.exprHelpTitleLet : t.exprHelpTitleExpr
  return (
    <div
      className="refs-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="refs-modal expr-help-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="expr-help-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="refs-modal-head expr-help-head">
          <div className="expr-help-head-text">
            <p className="expr-help-kind">{kindLabel}</p>
            <h3 id="expr-help-title">
              <code className="expr-help-token">{token}</code>
            </h3>
          </div>
          <button type="button" className="ghost tiny" onClick={onClose}>
            {t.exprHelpClose}
          </button>
        </div>
        <div className="expr-help-body">
          <section className="expr-help-section">
            <h4 className="expr-help-label">{t.exprHelpSectionSig}</h4>
            <pre className="expr-help-code">{entry.signature}</pre>
          </section>
          <section className="expr-help-section">
            <h4 className="expr-help-label">{t.exprHelpSectionSummary}</h4>
            <p className="expr-help-prose">{summary}</p>
          </section>
          {usage ? (
            <section className="expr-help-section">
              <h4 className="expr-help-label">{t.exprHelpSectionUsage}</h4>
              <p className="expr-help-prose">{usage}</p>
            </section>
          ) : null}
          {entry.example ? (
            <section className="expr-help-section">
              <h4 className="expr-help-label">{t.exprHelpSectionExample}</h4>
              <pre className="expr-help-code">{entry.example}</pre>
            </section>
          ) : null}
          <p className="expr-help-foot">{t.exprHelpFootnote}</p>
        </div>
      </div>
    </div>
  )
}

function RefsModal({
  bindingIndex,
  refs,
  labelFor,
  onClose,
  onPick,
}: {
  bindingIndex: number
  refs: BindingLoc[]
  labelFor: (index: number) => string
  onClose: () => void
  onPick: (loc: BindingLoc) => void
}) {
  const { t } = useApp()
  const label = labelFor(bindingIndex)
  return (
    <div
      className="refs-modal-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        className="refs-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t.refsModalTitle(label)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="refs-modal-head">
          <h3>
            {t.refsModalTitle(label)}{' '}
            <span style={{ color: bindingColor(bindingIndex) }}>{label}</span>
          </h3>
          <button type="button" className="ghost tiny" onClick={onClose}>
            {t.refsModalClose}
          </button>
        </div>
        <ul className="refs-modal-list">
          {refs.map((ref, i) => (
            <li key={`${ref.ixIndex}-${ref.lineIndex}-${i}`}>
              <button
                type="button"
                className="refs-modal-row"
                onClick={() => onPick(ref)}
              >
                <code className="refs-modal-line">
                  <BindingColoredText
                    text={ref.line.trim()}
                    labelFor={labelFor}
                  />
                </code>
                <span className="refs-modal-ix">
                  {t.refsIxLabel} {ref.ixIndex}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function InstructionBody({
  ix,
  instructions,
  hasWriteAuthority,
  flashLine,
  refIndex,
  aliases,
  wireKey,
  labelFor,
  onValueClick,
  onRenameBinding,
  onFindRefs,
  onRenameAddress,
  onClearAddress,
  onExprClick,
}: {
  ix: ExploredInstruction
  instructions: ExploredInstruction[]
  hasWriteAuthority: boolean
  flashLine: number | null
  refIndex: Map<string, BindingLoc[]>
  aliases: Record<string, string>
  wireKey: string
  labelFor: (index: number) => string
  onValueClick: (bindingIndex: number) => void
  onRenameBinding: (bindingIndex: number) => void
  onFindRefs: (
    bindingIndex: number,
    defIx: number,
    defLine: number,
  ) => void
  onRenameAddress: (
    address: string,
    opts?: { preferGlobal?: boolean },
  ) => void
  onClearAddress: (address: string) => void
  onExprClick: (token: string, entry: GlossaryEntry) => void
}) {
  const { t } = useApp()
  const [dataEnc, setDataEnc] = useState<DataEncoding>('hex')
  /** Absolute account-list indexes currently flashing, with CPI role. */
  const [flashAccts, setFlashAccts] = useState<
    { abs: number; role: 'program' | 'key' | 'plain' }[]
  >([])
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setDataEnc('hex')
    setFlashAccts([])
  }, [ix.index, ix.programId, ix.dataLen])

  useEffect(() => {
    return () => {
      if (flashTimer.current) clearTimeout(flashTimer.current)
    }
  }, [])

  const frameIdx = ix.isIfx ? ifxFrameAccountIndex(ix) : 0
  // Optional Frame sentinel (assert 0.2.1+) still occupies keys[0].
  const remainingBase = ix.isIfx
    ? (frameIdx === null ? 1 : frameIdx + 1) + (hasWriteAuthority ? 1 : 0)
    : 0

  /**
   * Highlight remaining_accounts slice `[start, start+len)`.
   * Ifx: wire indexes skip frame at keys[0] (and write-gate authority at keys[1]
   * on private Frames), so abs = remaining + remainingBase.
   * `role` paints the first slot as CPI program when requested.
   */
  const focusRemainingRange = useCallback(
    (
      start: number,
      len: number,
      opts?: { firstRole?: 'program' | 'key' | 'plain' },
    ) => {
      if (len <= 0) return
      const firstRole = opts?.firstRole ?? 'plain'
      const list: { abs: number; role: 'program' | 'key' | 'plain' }[] = []
      for (let i = 0; i < len; i++) {
        const rem = start + i
        const abs = ix.isIfx ? rem + remainingBase : rem
        if (abs < 0 || abs >= ix.accounts.length) continue
        list.push({
          abs,
          role:
            firstRole === 'program'
              ? i === 0
                ? 'program'
                : 'key'
              : firstRole === 'key'
                ? 'key'
                : 'plain',
        })
      }
      if (list.length === 0) return
      document
        .getElementById(`ix-acct-${ix.index}-${list[0].abs}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      setFlashAccts(list)
      if (flashTimer.current) clearTimeout(flashTimer.current)
      flashTimer.current = setTimeout(() => setFlashAccts([]), 1200)
    },
    [ix.accounts.length, ix.index, ix.isIfx, remainingBase],
  )

  const focusRemainingAccount = useCallback(
    (
      remainingIndex: number,
      role: 'program' | 'key' | 'plain' = 'plain',
    ) => focusRemainingRange(remainingIndex, 1, { firstRole: role }),
    [focusRemainingRange],
  )

  return (
    <div className="ix-body">
      <section className="ix-section">
        <h3 className="ix-section-title">{t.program}</h3>
        <div className="ix-section-lead">
          {ix.programLabel ? (
            <strong className="ix-program-label">{ix.programLabel}</strong>
          ) : null}
          <AddressDisplay
            address={ix.programId}
            aliases={aliases}
            wireKey={wireKey}
            cluster={ix.ifxCluster}
            onRename={(address) =>
              onRenameAddress(address, { preferGlobal: true })
            }
            onClear={onClearAddress}
          />
        </div>
        {(ix.ixLabel || ix.ifxName || ix.ifxCluster) && (
          <dl className="ix-meta-dl">
            {(ix.ixLabel || ix.ifxName) && (
              <div>
                <dt>{t.instruction}</dt>
                <dd>
                  <code>{ix.ixLabel ?? ix.ifxName}</code>
                  {ix.discriminator !== undefined && (
                    <span className="muted"> · disc {ix.discriminator}</span>
                  )}
                </dd>
              </div>
            )}
            {ix.ifxCluster && (
              <div>
                <dt>cluster</dt>
                <dd>{ix.ifxCluster}</dd>
              </div>
            )}
          </dl>
        )}
      </section>

      <section className="ix-section">
        <h3 className="ix-section-title">{t.accounts}</h3>
        <ul
          className={
            ix.isIfx &&
            (hasWriteAuthority ||
              ix.l1?.args.kind === 'close_frame' ||
              ix.ifxName === 'ifx_close_frame')
              ? 'acct-list has-wide-idx'
              : 'acct-list'
          }
        >
          {ix.accounts.map((a, i) => {
            const named = ix.isIfx
              ? ifxAccountLabel(ix, i, t, hasWriteAuthority)
              : null
            const idxLabel = named
              ? named
              : ix.isIfx
                ? i === frameIdx
                  ? t.accountFrame
                  : i >= remainingBase
                    ? `#${i - remainingBase}`
                    : `#${i}`
                : `#${i}`
            const idxTitle = named
              ? named
              : ix.isIfx
                ? i === frameIdx
                  ? t.accountFrame
                  : t.accountRemainingHint
                : t.accountIndex
            const flash = flashAccts.find((f) => f.abs === i)
            return (
              <li
                key={`${a.address}-${i}`}
                id={`ix-acct-${ix.index}-${i}`}
                className={
                  flash
                    ? flash.role === 'program'
                      ? 'is-flash-program'
                      : 'is-flash'
                    : undefined
                }
              >
                <span className="acct-idx" title={idxTitle}>
                  {idxLabel}
                </span>
                <span className="acct-flags" aria-label={roleAria(a.role, t)}>
                  {flash?.role === 'program' && (
                    <span className="flag flag-program">
                      {t.accountRoleCpiProgram}
                    </span>
                  )}
                  <span
                    className={
                      a.role.signer ? 'flag flag-signer' : 'flag flag-off'
                    }
                  >
                    {t.accountRoleSigner}
                  </span>
                  <span
                    className={
                      a.role.writable ? 'flag flag-writable' : 'flag flag-off'
                    }
                  >
                    {t.accountRoleWritable}
                  </span>
                </span>
                <AddressDisplay
                  address={a.address}
                  aliases={aliases}
                  wireKey={wireKey}
                  cluster={ix.ifxCluster}
                  onRename={onRenameAddress}
                  onClear={onClearAddress}
                />
              </li>
            )
          })}
          {ix.accounts.length === 0 && <li className="muted">—</li>}
        </ul>
      </section>

      {ix.l1 && (
        <section className="ix-section">
          <h3 className="ix-section-title">{t.argsL1}</h3>
          {ix.l1.missingFrameReset && (
            <p className="l1-warn" role="status">
              {t.missingFrameResetWarn}
            </p>
          )}
          {ix.l1.frameRequiredMissing && (
            <p className="l1-warn" role="status">
              {t.frameRequiredMissingWarn}
            </p>
          )}
          {ix.l1.frameOmitted && !ix.l1.frameRequiredMissing && (
            <p className="l1-note" role="status">
              {t.frameOmittedNote}
            </p>
          )}
          <ul className="l1-lines">
            {ix.l1.lines.map((line, i) => {
              const defHead = /^\$(\d+)\s*←/.exec(line)
              const bindingIndex = defHead ? Number(defHead[1]) : null
              const refs =
                bindingIndex !== null
                  ? refsForDef(refIndex, ix.index, i)
                  : []
              return (
                <li
                  key={i}
                  id={`ix-l1-${ix.index}-${i}`}
                  className={flashLine === i ? 'is-flash' : undefined}
                >
                  <div className="l1-line-row">
                    <L1LineWithLinks
                      line={line}
                      labelFor={labelFor}
                      addressLabelFor={(addr) => aliases[addr] || addr}
                      defBindingIndex={bindingIndex}
                      onAcctClick={focusRemainingAccount}
                      onRangeClick={focusRemainingRange}
                      onValueClick={onValueClick}
                      onRenameBinding={onRenameBinding}
                      onAddressClick={(addr) =>
                        window.open(
                          solscanAccountUrl(addr, ix.ifxCluster),
                          '_blank',
                          'noopener,noreferrer',
                        )
                      }
                      onAddressRename={onRenameAddress}
                      onExprClick={onExprClick}
                    />
                    {bindingIndex !== null && (
                      <button
                        type="button"
                        className={[
                          'refs-btn',
                          refs.length === 0 ? 'is-empty' : '',
                        ].join(' ')}
                        disabled={refs.length === 0}
                        title={
                          refs.length === 0
                            ? t.noRefs
                            : t.findRefs(refs.length)
                        }
                        onClick={(e) => {
                          e.stopPropagation()
                          onFindRefs(bindingIndex, ix.index, i)
                        }}
                      >
                        {refs.length === 0
                          ? t.noRefs
                          : t.findRefs(refs.length)}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {listRawCpiPatchMaps(ix.l1.args).map((map, i) => (
            <RawCpiByteBar
              key={`${map.label ?? 'raw'}-${map.dataLen}-${i}`}
              map={map}
              onValueClick={onValueClick}
              bindingByteSize={(n) =>
                bindingByteSizeAt(instructions, ix.index, n)
              }
            />
          ))}
          <details className="l1-raw">
            <summary>{t.argsRaw}</summary>
            <pre>{JSON.stringify(ix.l1.args, jsonReplacer, 2)}</pre>
          </details>
        </section>
      )}

      {ix.known?.args && (
        <section className="ix-section">
          <h3 className="ix-section-title">{t.argsKnown}</h3>
          <ul className="l1-lines">
            {Object.entries(ix.known.args).map(([k, v]) => (
              <li key={k}>
                <code>
                  {k} = {String(v)}
                </code>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="ix-section">
        <h3 className="ix-section-title">{t.data}</h3>
        <div className="data-enc-row" role="group" aria-label={t.dataEncoding}>
          {DATA_ENCODINGS.map((enc) => (
            <button
              key={enc}
              type="button"
              className={['enc-chip', dataEnc === enc ? 'is-active' : ''].join(
                ' ',
              )}
              onClick={() => setDataEnc(enc)}
            >
              {enc}
            </button>
          ))}
          <span className="muted data-enc-len">{ix.dataLen} B</span>
          {ix.dataLen > 0 && <CopyBytesButtons bytes={ix.data} />}
        </div>
        <pre className="data-blob">
          {ix.dataLen === 0 ? '—' : formatBytes(ix.data, dataEnc)}
        </pre>
        {ix.isIfx && !ix.l1 && <p className="muted">{t.payloadBytes}</p>}
      </section>

      {ix.docsSlug && (
        <div className="detail-links">
          <Link to={`/docs/${ix.docsSlug}`}>{t.docs}</Link>
        </div>
      )}
    </div>
  )
}

function pushExprLinkedText(
  text: string,
  keyStart: number,
  onExprClick: (token: string, entry: GlossaryEntry) => void,
): { nodes: ReactNode[]; nextKey: number } {
  const nodes: ReactNode[] = []
  let key = keyStart
  for (const part of splitExprGlossaryTokens(text)) {
    if (part.kind === 'text') {
      if (part.text) nodes.push(<span key={key++}>{part.text}</span>)
      continue
    }
    nodes.push(
      <button
        key={key++}
        type="button"
        className="expr-ref"
        title={part.entry.signature}
        onClick={(e) => {
          e.stopPropagation()
          onExprClick(part.token, part.entry)
        }}
      >
        {part.token}
      </button>,
    )
  }
  return { nodes, nextKey: key }
}

/**
 * Turn `$3`, `#5`, `prog=#0`, `keys[1..+2]`, expr ops, and legacy `accts[…]`
 * into links.
 */
function L1LineWithLinks({
  line,
  labelFor,
  addressLabelFor,
  defBindingIndex,
  onAcctClick,
  onRangeClick,
  onValueClick,
  onRenameBinding,
  onAddressClick,
  onAddressRename,
  onExprClick,
}: {
  line: string
  labelFor: (index: number) => string
  addressLabelFor: (address: string) => string
  /** When set, the leading `$N ←` binding opens rename instead of jump-to-def. */
  defBindingIndex?: number | null
  onAcctClick: (
    index: number,
    role?: 'program' | 'key' | 'plain',
  ) => void
  onRangeClick: (
    start: number,
    len: number,
    opts?: { firstRole?: 'program' | 'key' | 'plain' },
  ) => void
  onValueClick: (bindingIndex: number) => void
  onRenameBinding?: (bindingIndex: number) => void
  onAddressClick: (address: string) => void
  onAddressRename: (address: string) => void
  onExprClick: (token: string, entry: GlossaryEntry) => void
}) {
  const { t } = useApp()
  const nodes: ReactNode[] = []
  const re =
    /prog=#(\d+)|keys\[(\d+)\.\.\+(\d+)\]|accts\[(\d+)\.\.\+(\d+)\]|\$(\d+)|#(\d+)|([1-9A-HJ-NP-Za-km-z]{32,44})/g
  let last = 0
  let m: RegExpExecArray | null
  let key = 0
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) {
      const chunk = pushExprLinkedText(
        line.slice(last, m.index),
        key,
        onExprClick,
      )
      nodes.push(...chunk.nodes)
      key = chunk.nextKey
    }
    if (m[1] !== undefined) {
      const idx = Number(m[1])
      nodes.push(
        <button
          key={key++}
          type="button"
          className="acct-ref acct-ref-prog"
          title={`${t.accountRoleCpiProgram} · remaining #${idx}`}
          onClick={(e) => {
            e.stopPropagation()
            onAcctClick(idx, 'program')
          }}
        >
          {m[0]}
        </button>,
      )
    } else if (m[2] !== undefined && m[3] !== undefined) {
      const start = Number(m[2])
      const len = Number(m[3])
      nodes.push(
        <button
          key={key++}
          type="button"
          className="acct-ref acct-ref-range"
          title={`CPI keys · remaining [${start} .. ${start + len})`}
          onClick={(e) => {
            e.stopPropagation()
            onRangeClick(start, len, { firstRole: 'key' })
          }}
        >
          {m[0]}
        </button>,
      )
    } else if (m[4] !== undefined && m[5] !== undefined) {
      const start = Number(m[4])
      const len = Number(m[5])
      nodes.push(
        <button
          key={key++}
          type="button"
          className="acct-ref acct-ref-range"
          title={`remaining [${start} .. ${start + len}) · [0]=program`}
          onClick={(e) => {
            e.stopPropagation()
            onRangeClick(start, len, { firstRole: 'program' })
          }}
        >
          {m[0]}
        </button>,
      )
    } else if (m[6] !== undefined) {
      const idx = Number(m[6])
      const label = labelFor(idx)
      const isDefSite =
        onRenameBinding != null &&
        defBindingIndex != null &&
        idx === defBindingIndex &&
        m.index === 0
      nodes.push(
        <button
          key={key++}
          type="button"
          className="value-ref"
          title={isDefSite ? t.frameRenameTitle : `$${idx}`}
          style={{ color: bindingColor(idx) }}
          onClick={(e) => {
            e.stopPropagation()
            if (isDefSite) onRenameBinding(idx)
            else onValueClick(idx)
          }}
        >
          {label}
        </button>,
      )
    } else if (m[7] !== undefined) {
      const idx = Number(m[7])
      nodes.push(
        <button
          key={key++}
          type="button"
          className="acct-ref"
          onClick={(e) => {
            e.stopPropagation()
            onAcctClick(idx)
          }}
        >
          #{idx}
        </button>,
      )
    } else {
      const addr = m[8]!
      const label = addressLabelFor(addr)
      nodes.push(
        <span key={key++} className="addr-inline">
          <button
            type="button"
            className="addr-inline-link"
            title={`${t.addressOpenSolscan}\n${addr}`}
            onClick={(e) => {
              e.stopPropagation()
              onAddressClick(addr)
            }}
          >
            {label === addr ? shortenAddress(addr, 6, 6) : label}
          </button>
          <button
            type="button"
            className="addr-inline-alias"
            title={t.addressAlias}
            onClick={(e) => {
              e.stopPropagation()
              onAddressRename(addr)
            }}
          >
            ✎
          </button>
        </span>,
      )
    }
    last = m.index + m[0].length
  }
  if (last < line.length) {
    const chunk = pushExprLinkedText(line.slice(last), key, onExprClick)
    nodes.push(...chunk.nodes)
  }
  return <code className="l1-line-code">{nodes}</code>
}

/** Color `$N` in plain summary / non-interactive text; honor aliases. */
function BindingColoredText({
  text,
  labelFor,
}: {
  text: string
  labelFor?: (index: number) => string
}) {
  const nodes: ReactNode[] = []
  const re = /\$(\d+)/g
  let last = 0
  let m: RegExpExecArray | null
  let key = 0
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(<span key={key++}>{text.slice(last, m.index)}</span>)
    }
    const idx = Number(m[1])
    nodes.push(
      <span
        key={key++}
        className="value-swatch"
        style={{ color: bindingColor(idx) }}
        title={`$${idx}`}
      >
        {labelFor?.(idx) ?? `$${idx}`}
      </span>,
    )
    last = m.index + m[0].length
  }
  if (nodes.length === 0) return <>{text}</>
  if (last < text.length) {
    nodes.push(<span key={key++}>{text.slice(last)}</span>)
  }
  return <>{nodes}</>
}

/**
 * Frame account slot: create/close put frame at index 1; other Ifx ixs at 0.
 * Returns `null` when assert/assert_multi omitted Frame (program-id sentinel, 0.2.1+).
 */
function ifxFrameAccountIndex(ix: {
  ifxName?: string
  programId?: string
  accounts?: readonly { address: string }[]
  l1?: { args: { kind: string } }
}): number | null {
  const kind = ix.l1?.args.kind
  const name = ix.ifxName
  if (
    kind === 'create_frame' ||
    kind === 'close_frame' ||
    name === 'ifx_create_frame' ||
    name === 'ifx_close_frame'
  ) {
    return 1
  }
  if (isAssertLikeIx(ix) && assertFrameOmitted(ix)) {
    return null
  }
  return 0
}

function ifxAccountLabel(
  ix: {
    ifxName?: string
    programId?: string
    accounts?: readonly { address: string }[]
    l1?: { args: { kind: string } }
  },
  i: number,
  t: ReturnType<typeof useApp>['t'],
  hasWriteAuthority = false,
): string | null {
  const kind = ix.l1?.args.kind
  const name = ix.ifxName
  if (kind === 'close_frame' || name === 'ifx_close_frame') {
    if (i === 0) return t.accountAuthority
    if (i === 1) return t.accountFrame
    if (i === 2) return t.accountDestination
    return null
  }
  if (kind === 'create_frame' || name === 'ifx_create_frame') {
    if (i === 0) return t.accountPayer
    if (i === 1) return t.accountFrame
    return null
  }
  if (isAssertLikeIx(ix) && i === 0 && assertFrameOmitted(ix)) {
    return t.accountFrameOmitted
  }
  if (hasWriteAuthority && i === 1) {
    return t.accountAuthority
  }
  return null
}

function roleAria(
  role: ExploredInstruction['accounts'][number]['role'],
  t: ReturnType<typeof useApp>['t'],
): string {
  return [
    `${t.accountRoleSigner}: ${role.signer}`,
    `${t.accountRoleWritable}: ${role.writable}`,
  ].join(', ')
}

function jsonReplacer(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString()
  return value
}

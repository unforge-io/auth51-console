'use client'

import { useCallback, useState } from 'react'
import { useControlPlane } from '@/lib/console/controlPlane'
import {
  getToolInventory, assignGrant, formatRegisteredAt, AuthorityError,
  type PipelineTool,
} from '@/lib/console/api'
import { LiveIndicator } from '@/components/console/LiveIndicator'
import { useAutoRefresh } from '@/lib/console/useAutoRefresh'
import { useRefreshInterval } from '@/lib/console/useRefreshInterval'
import { cn } from '@/lib/utils'

/**
 * In pipeline › Non-MCP tools — operations agents tried that their grant does not cover.
 *
 * Built from the app's recent mint decisions: an attempt outside an agent's grant is
 * denied when the grant enforces, and allowed-but-flagged when it only observes. Each
 * row is a candidate for a deliberate decision: grant it to the agents that need it, or
 * leave it denied. Granting is never automatic; the operator confirms who gets what.
 */
export default function PipelineToolsPage() {
  const { currentContext } = useControlPlane()
  const [rows, setRows] = useState<PipelineTool[]>([])
  const [scanned, setScanned] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [granting, setGranting] = useState<PipelineTool | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!currentContext) return
    setLoading(true)
    try {
      const inv = await getToolInventory(currentContext)
      setRows(inv.pipeline); setScanned(inv.decisions_scanned)
      setError(null); setUnsupported(false)
    } catch (e) {
      // 404 means either an older authority without this endpoint, or an unknown app.
      if (e instanceof AuthorityError && e.status === 404 && !JSON.stringify(e.detail ?? '').includes('unknown app')) setUnsupported(true)
      else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [currentContext])

  const { intervalMs, setIntervalMs } = useRefreshInterval()
  const { lastUpdatedAt, tickedAt } = useAutoRefresh({ intervalMs, fetcher: load, enabled: !!currentContext })

  if (!currentContext) {
    return <div className="p-6 text-c-text-2 text-sm">Connect a control plane to see the tools your agents tried to use.</div>
  }

  return (
    <div className="max-w-6xl mx-auto px-6 py-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-mono tracking-wider uppercase text-c-text-3 mb-1">Administration · In pipeline</p>
          <h1 className="text-[20px] font-semibold text-c-text tracking-tight">Non-MCP tools</h1>
          <p className="mt-1 text-[12.5px] text-c-text-2 max-w-2xl leading-relaxed">
            Operations agents in <span className="font-mono">{currentContext.appId ?? 'Patchet'}</span> tried to call that
            their grant does not cover. Grant the ones they need; leave the rest denied.
          </p>
        </div>
        <LiveIndicator lastUpdatedAt={lastUpdatedAt} tick={tickedAt} loading={loading}
          onRefresh={load} intervalMs={intervalMs} onIntervalChange={setIntervalMs} />
      </div>

      {unsupported && (
        <div className="mt-6 rounded-md border border-c-border bg-c-surface p-4 text-[12.5px] text-c-text-2">
          The connected authority does not offer the tool inventory yet. It arrives with the next authority deployment.
        </div>
      )}
      {error && <div className="mt-4 p-2 text-[12px] text-c-danger bg-c-danger/10 rounded" role="alert">{error}</div>}
      {notice && <div className="mt-4 px-3 py-2 rounded-md border border-c-border bg-c-surface text-[12.5px] text-c-text-2" role="status">{notice}</div>}

      {!unsupported && !error && rows.length === 0 && !loading && (
        <div className="mt-6 text-[12.5px] text-c-text-2">
          No agent has tried an operation outside its grant in the last {scanned} decisions.
        </div>
      )}

      {rows.length > 0 && (
        <div className="mt-5 overflow-x-auto rounded-lg border border-c-border">
          <table className="w-full text-[12px]">
            <thead className="bg-c-surface text-c-text-3">
              <tr>
                <th className="text-left font-medium px-3 py-2">Operation</th>
                <th className="text-left font-medium px-3 py-2">Tier</th>
                <th className="text-left font-medium px-3 py-2">Tried by</th>
                <th className="text-right font-medium px-3 py-2">Attempts</th>
                <th className="text-left font-medium px-3 py-2">Last seen</th>
                <th className="px-3 py-2"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.scope} className="border-t border-c-border align-top">
                  <td className="px-3 py-2">
                    <div className="font-mono text-c-text">
                      {r.method && <span className="text-c-text-2 mr-1.5">{r.method}</span>}
                      {r.path ?? r.scope}
                    </div>
                    <div className="mt-0.5 text-[11px] text-c-text-3">
                      {r.rs_id && <span className="font-mono">{r.rs_id}</span>}
                      {r.operation_id && <span> · {r.operation_id}</span>}
                      {!r.registered && <span className="ml-1 text-c-warning">· not in the catalog</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono text-c-text-2">{r.tier ?? '—'}</td>
                  <td className="px-3 py-2 font-mono text-c-text-2">{r.agents_tried.join(', ') || 'unknown agent'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <span className="text-c-text">{r.attempts}</span>
                    {r.allowed_in_observe > 0 && (
                      <div className="text-[10.5px] text-c-warning" title="Let through because the grant only observes">
                        {r.allowed_in_observe} let through (observe)
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-c-text-2 whitespace-nowrap">{formatRegisteredAt(r.last_seen)}</td>
                  <td className="px-3 py-2 text-right">
                    {r.agents_tried.length > 0 && (
                      <button onClick={() => { setNotice(null); setGranting(r) }}
                        className="rounded-md border border-c-border px-2.5 py-1 text-[11.5px] text-c-text-2 hover:border-c-accent hover:text-c-text">
                        Grant…
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {granting && (
        <GrantDialog tool={granting} onClose={() => setGranting(null)}
          onDone={async (msg) => { setGranting(null); setNotice(msg); await load() }} />
      )}
    </div>
  )
}

function GrantDialog({ tool, onClose, onDone }: {
  tool: PipelineTool
  onClose: () => void
  onDone: (message: string) => void
}) {
  const { currentContext } = useControlPlane()
  const [selected, setSelected] = useState<Set<string>>(new Set(tool.agents_tried))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const highConsequence = ['FINANCIAL', 'DESTRUCTIVE', 'SECURITY'].includes((tool.tier ?? '').toUpperCase())

  const grant = async () => {
    if (!currentContext || selected.size === 0) return
    setBusy(true); setError(null)
    try {
      for (const agent of selected) {
        // Union onto the agent's current grant; nothing else it holds changes.
        await assignGrant(currentContext, agent, [tool.scope], { replace: false })
      }
      onDone(`Granted ${tool.method ?? ''} ${tool.path ?? tool.scope} to ${[...selected].join(', ')}.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Grant operation"
        className="w-full max-w-lg bg-c-surface border border-c-border rounded-xl shadow-2xl p-5">
        <h2 className="text-[16px] font-semibold text-c-text">Grant this operation</h2>
        <p className="mt-1 font-mono text-[12.5px] text-c-text">{tool.method} {tool.path ?? tool.scope}</p>
        <p className="mt-0.5 text-[11.5px] text-c-text-3 font-mono break-all">{tool.scope}</p>
        {highConsequence && (
          <p className="mt-3 text-[12px] text-c-warning">
            This is a {tool.tier} operation. Consider a workflow guard (an amount cap or a human approval)
            under Registered workflows as well as granting it.
          </p>
        )}
        {!tool.registered && (
          <p className="mt-3 text-[12px] text-c-warning">
            This operation is not in the authority&apos;s catalog, so it has no consequence tier yet.
          </p>
        )}
        <fieldset className="mt-4">
          <legend className="text-[11.5px] font-medium text-c-text uppercase tracking-wide">Agents</legend>
          <div className="mt-2 space-y-1.5">
            {tool.agents_tried.map((a) => (
              <label key={a} className="flex items-center gap-2 text-[12.5px] text-c-text">
                <input type="checkbox" checked={selected.has(a)}
                  onChange={(e) => setSelected((prev) => {
                    const next = new Set(prev)
                    if (e.target.checked) next.add(a); else next.delete(a)
                    return next
                  })} />
                <span className="font-mono">{a}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {error && <div className="mt-3 p-2 text-[12px] text-c-danger bg-c-danger/10 rounded" role="alert">{error}</div>}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 rounded-md text-[12.5px] text-c-text-2 hover:bg-c-surface-2">Cancel</button>
          <button onClick={grant} disabled={busy || selected.size === 0}
            className={cn('px-3 py-1.5 rounded-md text-[12.5px] font-medium text-white disabled:opacity-50',
              highConsequence ? 'bg-c-warning' : 'bg-c-accent hover:bg-c-accent-2')}>
            {busy ? 'Granting…' : `Grant to ${selected.size} agent${selected.size === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  )
}

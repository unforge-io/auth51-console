'use client'

import { useCallback, useState } from 'react'
import Link from 'next/link'
import { useControlPlane } from '@/lib/console/controlPlane'
import {
  listAppGates, recordApproval, recordValuePin, formatRegisteredAt, AuthorityError,
  type ExecutionGate,
} from '@/lib/console/api'
import { ApprovalGate, ValuePinGate } from '@/components/console/HumanGates'
import { LiveIndicator } from '@/components/console/LiveIndicator'
import { useAutoRefresh } from '@/lib/console/useAutoRefresh'
import { useRefreshInterval } from '@/lib/console/useRefreshInterval'
import { cn } from '@/lib/utils'

/**
 * HITL control — every action in this app that is waiting on a person, across all runs.
 *
 * An agent's action is held when a workflow requires a human approval, or a value bound
 * requires a person to confirm (pin) the value. The verdict is recorded at the Authority,
 * and the waiting agent — on our infrastructure or the customer's — carries on or stops.
 * The same controls appear on a single run's trace; this page is the inbox across runs.
 */
export default function HitlControlPage() {
  const { currentContext } = useControlPlane()
  const [view, setView] = useState<'pending' | 'all'>('pending')
  const [gates, setGates] = useState<ExecutionGate[]>([])
  const [error, setError] = useState<string | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [loading, setLoading] = useState(false)
  const [deciding, setDeciding] = useState<string | null>(null)
  const [decideError, setDecideError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!currentContext) return
    setLoading(true)
    try {
      setGates(await listAppGates(currentContext, view))
      setError(null); setUnsupported(false)
    } catch (e) {
      if (e instanceof AuthorityError && e.status === 404) setUnsupported(true)
      else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [currentContext, view])

  const { intervalMs, setIntervalMs } = useRefreshInterval()
  const { lastUpdatedAt, tickedAt } = useAutoRefresh({ intervalMs, fetcher: load, enabled: !!currentContext })

  const decide = useCallback(async (g: ExecutionGate, send: () => Promise<unknown>) => {
    setDeciding(key(g)); setDecideError(null)
    try {
      await send()
      await load()
    } catch (e) {
      setDecideError(describeError(e))
    } finally {
      setDeciding(null)
    }
  }, [load])

  if (!currentContext) {
    return <div className="p-6 text-c-text-2 text-sm">Connect a control plane to see actions waiting on a person.</div>
  }

  const pending = gates.filter((g) => g.status === 'pending')

  return (
    <div className="max-w-4xl mx-auto px-6 py-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-mono tracking-wider uppercase text-c-text-3 mb-1">Policy · Enforcement</p>
          <h1 className="text-[20px] font-semibold text-c-text tracking-tight">HITL control</h1>
          <p className="mt-1 text-[12.5px] text-c-text-2 max-w-2xl leading-relaxed">
            Actions in <span className="font-mono">{currentContext.appId ?? 'Patchet'}</span> held for a person:
            approvals and value pins, across every run. The agent waits until you decide.
          </p>
        </div>
        <LiveIndicator lastUpdatedAt={lastUpdatedAt} tick={tickedAt} loading={loading}
          onRefresh={load} intervalMs={intervalMs} onIntervalChange={setIntervalMs} />
      </div>

      <div className="mt-5 flex items-center gap-1 text-[12px]" role="tablist" aria-label="Which gates to show">
        {(['pending', 'all'] as const).map((v) => (
          <button key={v} role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={cn('px-2.5 py-1 rounded-md border',
              view === v ? 'border-c-accent text-c-text bg-c-surface' : 'border-c-border text-c-text-2 hover:text-c-text')}>
            {v === 'pending' ? `Waiting${view === 'pending' ? ` (${pending.length})` : ''}` : 'History'}
          </button>
        ))}
      </div>

      {unsupported && (
        <div className="mt-6 rounded-md border border-c-border bg-c-surface p-4 text-[12.5px] text-c-text-2">
          The connected authority does not offer this list yet. It arrives with the next authority deployment;
          until then, held actions are shown on each run under Traces.
        </div>
      )}
      {error && <div className="mt-4 p-2 text-[12px] text-c-danger bg-c-danger/10 rounded" role="alert">{error}</div>}
      {decideError && <div className="mt-4 p-2 text-[12px] text-c-danger bg-c-danger/10 rounded" role="alert">{decideError}</div>}

      {!unsupported && !error && gates.length === 0 && !loading && (
        <div className="mt-6 text-[12.5px] text-c-text-2">
          {view === 'pending' ? 'Nothing is waiting on a person right now.' : 'No held actions yet.'}
        </div>
      )}

      <div className="mt-4 space-y-4">
        {gates.map((g) => (
          <div key={key(g)} className="rounded-lg border border-c-border bg-c-bg p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]">
              <div className="text-c-text">
                <span className="font-mono">{g.agent_id || 'agent'}</span>
                <span className="text-c-text-2"> wants to call </span>
                <span className="font-mono">{g.action || g.step}</span>
                <span className="ml-2 text-[10.5px] px-1.5 py-0.5 rounded border border-c-border text-c-text-3">
                  {g.kind === 'value_pin' ? 'value pin' : 'approval'}
                </span>
              </div>
              <div className="text-c-text-3">
                <Link href={`/console/executions?execution=${encodeURIComponent(g.execution_id)}`}
                  className="font-mono hover:text-c-text">{g.execution_id}</Link>
                <span> · {formatRegisteredAt(g.created_at)}</span>
              </div>
            </div>

            {g.proposed && Object.keys(g.proposed).length > 0 && (
              <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5 text-[11.5px]">
                {Object.entries(g.proposed).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="font-mono text-c-text-2">{k}</dt>
                    <dd className="font-mono text-c-text break-all">{typeof v === 'string' ? v : JSON.stringify(v)}</dd>
                  </div>
                ))}
              </dl>
            )}

            {g.status === 'pending' ? (
              g.kind === 'value_pin' ? (
                <ValuePinGate reason={g.reason} targets={g.targets} proposed={g.proposed ?? undefined}
                  busy={deciding !== null}
                  onDecide={(decision, pins) => decide(g, () =>
                    recordValuePin(currentContext, g.execution_id, g.step, pins, decision))} />
              ) : (
                <ApprovalGate reason={g.reason} busy={deciding !== null}
                  onResume={(a) => decide(g, () =>
                    recordApproval(currentContext, g.execution_id, g.step, a.decision === 'approve' ? 'approve' : 'deny'))} />
              )
            ) : (
              <div className="mt-2 text-[11.5px] text-c-text-2">
                <span className={cn('px-1.5 py-0.5 rounded',
                  g.status === 'denied' ? 'bg-c-danger/15 text-c-danger' : 'bg-c-success/15 text-c-success')}>
                  {g.status}
                </span>
                {g.decided_by && <span> by {g.decided_by}</span>}
                {g.decided_at && <span> · {formatRegisteredAt(g.decided_at)}</span>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

const key = (g: ExecutionGate) => `${g.execution_id}:${g.step}:${g.kind}`

function describeError(err: unknown): string {
  if (err instanceof AuthorityError) {
    const d = err.detail
    if (d && typeof d === 'object' && 'detail' in d) {
      const inner = (d as { detail: unknown }).detail
      return typeof inner === 'string' ? inner : JSON.stringify(inner)
    }
    return err.message
  }
  return err instanceof Error ? err.message : String(err)
}

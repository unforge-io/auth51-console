'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useControlPlane } from '@/lib/console/controlPlane'
import {
  listExecutions, getExecutionTrace, formatRegisteredAt, recordApproval, recordValuePin,
  type ExecutionGate, type ExecutionSummary, type ExecutionTrace, AuthorityError,
} from '@/lib/console/api'
import { TraceWaterfall, type Span } from '@/components/console/TraceWaterfall'
import { ApprovalGate, ValuePinGate } from '@/components/console/HumanGates'
import { LiveIndicator } from '@/components/console/LiveIndicator'
import { useAutoRefresh } from '@/lib/console/useAutoRefresh'
import { useRefreshInterval } from '@/lib/console/useRefreshInterval'
import { cn } from '@/lib/utils'

/**
 * Executions — every governed run the Authority has seen for this app, from ANY
 * auth51 client: the studio workforce OR a custom app that only imported the client.
 * Each run opens an execution and mints here, so this is where a customer's own
 * agentic app shows up — its governance decisions (allow/deny, identity, workflow,
 * consequence tier) and, when the client exports them, its trace spans (the same
 * waterfall the studio shows). Not tied to the studio; scoped per app.
 *
 * A run that is waiting on a person (a human approval, or a value pin) shows the same
 * Approve / Deny / Pin controls the studio lane has. The verdict goes to the Authority;
 * the agent — on our infrastructure or the customer's — picks it up and carries on.
 * The view refreshes itself, so a run can be watched while it is going.
 */
export default function ExecutionsPage() {
  const { currentContext } = useControlPlane()
  const [rows, setRows] = useState<ExecutionSummary[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [trace, setTrace] = useState<ExecutionTrace | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deciding, setDeciding] = useState<string | null>(null)
  const [gateError, setGateError] = useState<string | null>(null)
  // The run on screen, readable from the refresh tick without re-creating it.
  const selectedRef = useRef<string | null>(null)

  // One refresh: the run list, plus the open run's trace (so a live run and its gates
  // stay current). The open trace is replaced in place — never blanked — so a half-typed
  // pin value survives a tick.
  const load = useCallback(async () => {
    if (!currentContext) return
    setLoading(true)
    try {
      setRows(await listExecutions(currentContext))
      const open = selectedRef.current
      if (open) {
        const fresh = await getExecutionTrace(currentContext, open)
        if (selectedRef.current === open) setTrace(fresh)
      }
      setError(null)
    } catch (e) {
      setError(e instanceof AuthorityError ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [currentContext])

  const { intervalMs, setIntervalMs } = useRefreshInterval()
  const { lastUpdatedAt, tickedAt } = useAutoRefresh({
    intervalMs,
    fetcher: load,
    enabled: !!currentContext,
  })

  const openTrace = useCallback(async (executionId: string) => {
    if (!currentContext) return
    selectedRef.current = executionId
    setSelected(executionId); setTrace(null); setGateError(null)
    try {
      const fresh = await getExecutionTrace(currentContext, executionId)
      if (selectedRef.current === executionId) setTrace(fresh)
    } catch (e) {
      setError(e instanceof AuthorityError ? e.message : String(e))
    }
  }, [currentContext])

  // Deep link: /console/executions?execution=<id> opens that run (used by HITL control).
  useEffect(() => {
    if (!currentContext) return
    const wanted = new URLSearchParams(window.location.search).get('execution')
    if (wanted && selectedRef.current !== wanted) void openTrace(wanted)
  }, [currentContext, openTrace])

  // Send a person's verdict to the Authority, then refresh so the gate shows as decided.
  const decide = useCallback(async (gate: ExecutionGate, send: () => Promise<unknown>) => {
    setDeciding(gateKey(gate)); setGateError(null)
    try {
      await send()
      await load()
    } catch (e) {
      setGateError(describeError(e))
    } finally {
      setDeciding(null)
    }
  }, [load])

  if (!currentContext) {
    return <div className="p-6 text-c-text-2 text-sm">Connect a control plane to view executions.</div>
  }

  return (
    <div className="flex h-full">
      {/* Executions list */}
      <div className="w-[420px] shrink-0 border-r border-c-border overflow-y-auto">
        <div className="flex items-center justify-between px-4 py-3 border-b border-c-border">
          <div>
            <h1 className="text-[14px] font-semibold text-c-text">Executions</h1>
            <p className="text-[11.5px] text-c-text-2">
              Governed runs for <span className="font-mono">{currentContext.appId ?? 'Patchet'}</span> — studio and custom apps.
            </p>
          </div>
          <LiveIndicator
            lastUpdatedAt={lastUpdatedAt}
            tick={tickedAt}
            loading={loading}
            onRefresh={load}
            intervalMs={intervalMs}
            onIntervalChange={setIntervalMs}
          />
        </div>
        {error && <div className="m-3 p-2 text-[11.5px] text-c-danger bg-c-danger/10 rounded">{error}</div>}
        {loading && rows.length === 0 && <div className="p-4 text-c-text-2 text-sm">Loading…</div>}
        {!loading && rows.length === 0 && (
          <div className="p-4 text-c-text-2 text-[12px]">
            No executions yet. Run a governed agent (studio or a custom app on the auth51 client) and it will appear here.
          </div>
        )}
        <ul>
          {rows.map((r) => (
            <li key={r.execution_id}>
              <button
                onClick={() => openTrace(r.execution_id)}
                className={cn(
                  'w-full text-left px-4 py-2.5 border-b border-c-border/60 hover:bg-c-surface-2',
                  selected === r.execution_id && 'bg-c-surface-2',
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[12px] text-c-text">{r.execution_id}</span>
                  <span className="flex items-center gap-1.5">
                    {(r.pending_gates ?? 0) > 0 && (
                      <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-c-warning/15 text-c-warning font-medium">
                        waiting on a person
                      </span>
                    )}
                    <StatusPill status={r.status} />
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-1 text-[11px] text-c-text-2">
                  <span>{r.workflow_id ? `guard: ${r.workflow_id}` : 'unbound'}</span>
                  <span>·</span>
                  <span>{r.mode}</span>
                  <span>·</span>
                  <span>{formatRegisteredAt(r.created_at)}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* Trace detail */}
      <div className="flex-1 overflow-y-auto">
        {!trace && <div className="p-6 text-c-text-2 text-sm">Select an execution to see its trace.</div>}
        {trace && (
          <div className="p-4">
            <div className="mb-3">
              <div className="font-mono text-[13px] text-c-text">{trace.execution_id}</div>
              <div className="text-[11.5px] text-c-text-2">
                {trace.workflow_id ? `guard ${trace.workflow_id}` : 'unbound'} · {trace.mode} · {trace.status}
              </div>
            </div>

            {/* Human gates — a run waiting on a person, with the controls to decide it */}
            <GatesSection
              gates={trace.gates ?? []}
              deciding={deciding}
              error={gateError}
              onApproval={(g, decision) => decide(g, () =>
                recordApproval(currentContext, g.execution_id, g.step, decision))}
              onPin={(g, decision, pins) => decide(g, () =>
                recordValuePin(currentContext, g.execution_id, g.step, pins, decision))}
            />

            {/* Governance decisions — the authorization timeline */}
            <h2 className="text-[12px] font-semibold text-c-text mt-4 mb-1">Governance decisions</h2>
            {trace.decisions.length === 0 && (
              <div className="text-[11.5px] text-c-text-2">No governed actions recorded for this run.</div>
            )}
            <div className="space-y-1">
              {trace.decisions.map((d, i) => {
                const claims = d.claims || {}
                const tool = (claims['tool_name'] as string) || (claims['action'] as string) || ''
                const scopes = (claims['scopes'] as string[] | undefined) || []
                return (
                  <div key={i} className="flex items-start gap-2 text-[11.5px] border border-c-border/60 rounded px-2 py-1.5">
                    <OutcomePill outcome={d.outcome} />
                    <div className="min-w-0">
                      <div className="text-c-text">
                        <span className="font-medium">{d.kind}</span>
                        {tool && <span className="font-mono ml-1">{tool}</span>}
                      </div>
                      {d.reason && <div className="text-c-text-2">{d.reason}</div>}
                      {scopes.length > 0 && (
                        <div className="text-c-text-2 font-mono truncate">{scopes.join(' ')}</div>
                      )}
                    </div>
                    <span className="ml-auto text-c-text-2 whitespace-nowrap">{formatRegisteredAt(d.created_at)}</span>
                  </div>
                )
              })}
            </div>

            {/* Trace waterfall — the same view the studio shows, from client-exported spans */}
            <h2 className="text-[12px] font-semibold text-c-text mt-5 mb-1">Trace</h2>
            {trace.spans.length === 0 ? (
              <div className="text-[11.5px] text-c-text-2">
                No spans exported for this run. Enable client span export (<span className="font-mono">trace_export=True</span> or <span className="font-mono">AUTH51_TRACE_EXPORT=1</span>) to see the full waterfall.
              </div>
            ) : (
              <TraceWaterfall spans={trace.spans as unknown as Span[]} />
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const gateKey = (g: ExecutionGate) => `${g.execution_id}:${g.step}:${g.kind}`

/** The Authority's own words when it has them (FastAPI puts the reason in `detail`). */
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

function GatesSection({ gates, deciding, error, onApproval, onPin }: {
  gates: ExecutionGate[]
  deciding: string | null
  error: string | null
  onApproval: (g: ExecutionGate, decision: 'approve' | 'deny') => void
  onPin: (g: ExecutionGate, decision: 'pin' | 'deny', pins: Record<string, unknown>) => void
}) {
  if (gates.length === 0) return null
  const pending = gates.filter((g) => g.status === 'pending')
  const decided = gates.filter((g) => g.status !== 'pending')
  return (
    <section className="mb-4" aria-label="Human gates">
      {pending.length > 0 && (
        <h2 className="text-[12px] font-semibold text-c-text mb-1">
          Waiting on a person
          <span className="ml-1.5 font-normal text-c-text-2">
            The agent is paused on this step until you decide.
          </span>
        </h2>
      )}
      {error && (
        <div className="mb-2 p-2 text-[11.5px] text-c-danger bg-c-danger/10 rounded" role="alert">{error}</div>
      )}
      {pending.map((g) => (
        <div key={gateKey(g)}>
          <Attempt gate={g} />
          {g.kind === 'value_pin' ? (
            <ValuePinGate
              reason={g.reason}
              targets={g.targets}
              proposed={g.proposed ?? undefined}
              busy={deciding !== null}
              onDecide={(decision, pins) => onPin(g, decision, pins)}
            />
          ) : (
            <ApprovalGate
              reason={g.reason}
              busy={deciding !== null}
              onResume={(answers) => onApproval(g, answers.decision === 'approve' ? 'approve' : 'deny')}
            />
          )}
        </div>
      ))}
      {decided.length > 0 && (
        <div className={pending.length > 0 ? 'mt-3 space-y-1' : 'space-y-1'}>
          {decided.map((g) => (
            <div key={gateKey(g)} className="flex items-start gap-2 text-[11.5px] border border-c-border/60 rounded px-2 py-1.5">
              <OutcomePill outcome={g.status === 'denied' ? 'deny' : g.status} />
              <div className="min-w-0 text-c-text">
                <span className="font-medium">{g.kind === 'value_pin' ? 'value pin' : 'approval'}</span>
                <span className="font-mono ml-1">{g.action || g.step}</span>
                {g.decided_by && <span className="text-c-text-2"> · by {g.decided_by}</span>}
              </div>
              {g.decided_at && (
                <span className="ml-auto text-c-text-2 whitespace-nowrap">{formatRegisteredAt(g.decided_at)}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/** What the agent tried to do — so the person decides on the actual request. */
function Attempt({ gate }: { gate: ExecutionGate }) {
  const args = gate.proposed && typeof gate.proposed === 'object' ? Object.entries(gate.proposed) : []
  return (
    <div className="mt-2 rounded-md border border-c-border bg-c-surface px-3 py-2 text-[11.5px]">
      <div className="text-c-text">
        <span className="font-mono">{gate.agent_id || 'agent'}</span>
        <span className="text-c-text-2"> wants to call </span>
        <span className="font-mono">{gate.action || gate.step}</span>
      </div>
      {args.length > 0 && (
        <dl className="mt-1.5 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5">
          {args.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-c-text-2">{k}</dt>
              <dd className="font-mono text-c-text break-all">
                {typeof v === 'string' ? v : JSON.stringify(v)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

function StatusPill({ status }: { status: string }) {
  const tone = status === 'open' ? 'bg-c-accent/15 text-c-accent-2'
    : status === 'closed' ? 'bg-c-success/15 text-c-success'
    : 'bg-c-surface-2 text-c-text-2'
  return <span className={cn('text-[10.5px] px-1.5 py-0.5 rounded', tone)}>{status}</span>
}

function OutcomePill({ outcome }: { outcome: string }) {
  const deny = outcome.toLowerCase().includes('deny')
  const esc = outcome.toLowerCase().includes('escal')
  const tone = deny ? 'bg-c-danger/15 text-c-danger'
    : esc ? 'bg-c-warning/15 text-c-text'
    : 'bg-c-success/15 text-c-success'
  return <span className={cn('text-[10px] px-1.5 py-0.5 rounded shrink-0 mt-0.5', tone)}>{outcome}</span>
}

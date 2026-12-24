'use client'

import { useCallback, useState } from 'react'

/**
 * Human gates — the controls a person uses to decide a run that is waiting on them.
 *
 * ONE set of components for every run, wherever the agent runs: the studio lane and the
 * Executions view (a customer's own auth51-client app) render exactly these. They only
 * collect the decision; the caller sends it — to the Authority, which is where the verdict
 * lives and where the mint reads it from.
 */

// HITL approval gate (step 1c). A mint that a derived workflow guard red-lined behind
// a human-approval step pauses the run instead of failing; the operator sanctions or
// blocks the high-consequence action here. Approve → auth51.approve() records the
// satisfying step so the retried mint carries it; Deny → the run blocks the action.
export function ApprovalGate({ reason, busy, onResume }: {
  reason?: string
  busy: boolean
  onResume: (answers: Record<string, unknown>) => void
}) {
  return (
    <div className="mt-3 rounded-lg border border-c-danger/40 bg-c-danger/5 p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-c-danger">
        <span aria-hidden>●</span> Human approval required
      </div>
      <div className="mt-1.5 text-[12px] text-c-text-2">
        {reason || 'A high-consequence action needs human approval before it can proceed.'}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={() => onResume({ decision: 'approve' })}
          disabled={busy}
          className="rounded-md bg-c-success px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
        >
          Approve &amp; proceed
        </button>
        <button
          onClick={() => onResume({ decision: 'deny' })}
          disabled={busy}
          className="rounded-md border border-c-danger/50 px-3 py-1.5 text-[12px] font-semibold text-c-danger disabled:opacity-50"
        >
          Deny
        </button>
      </div>
    </div>
  )
}

// T3 value-pin gate (P7.D.3). A value-bound step (e.g. a payout amount, a transfer
// destination) can't mint until a human pins the ACTUAL value. The agent's proposed
// value is shown for review and is editable; the human Pins it (recorded at the Authority
// as source_provenance='human', then the run resumes and the retried mint freezes it) or
// Denies (the run stops). This is why a structurally-valid step carrying dangerous data —
// $50,000 where $500 was intended, a redirected destination — gets caught: the frozen
// value won't match a later deviation.
export function ValuePinGate({ reason, targets, proposed, busy, onDecide }: {
  reason?: string
  targets?: string[]
  proposed?: Record<string, unknown>
  busy: boolean
  onDecide: (decision: 'pin' | 'deny', pins: Record<string, unknown>) => void
}) {
  const keys = (targets && targets.length ? targets : Object.keys(proposed || {}))
  // Edited string values, seeded from the agent's proposal. We remember each target's
  // original JS type so the pin freezes a value of the SAME type the RS will re-check
  // against (a numeric amount must stay a number, not become "50000").
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {}
    for (const k of keys) {
      const v = proposed?.[k]
      o[k] = v === undefined || v === null ? '' : String(v)
    }
    return o
  })
  const coerce = useCallback((k: string): unknown => {
    const raw = vals[k] ?? ''
    const orig = proposed?.[k]
    if (typeof orig === 'number') { const n = Number(raw); return Number.isFinite(n) ? n : raw }
    if (typeof orig === 'boolean') return raw === 'true' || raw === '1'
    return raw
  }, [vals, proposed])
  const submit = useCallback((decision: 'pin' | 'deny') => {
    const pins: Record<string, unknown> = {}
    for (const k of keys) pins[k] = coerce(k)
    onDecide(decision, pins)
  }, [keys, coerce, onDecide])
  return (
    <div className="mt-3 rounded-lg border border-c-warning/40 bg-c-warning/5 p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-c-warning">
        <span aria-hidden>◆</span> Human value pin required
      </div>
      <div className="mt-1.5 text-[12px] text-c-text-2">
        {reason || 'A value-bound step needs a human to confirm the actual operation value(s) before it can proceed.'}
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {keys.map((k) => (
          <label key={k} className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-c-text-2">{k}</span>
            <input
              value={vals[k] ?? ''}
              onChange={(e) => setVals((s) => ({ ...s, [k]: e.target.value }))}
              disabled={busy}
              className="rounded-md border border-c-border bg-c-bg px-2 py-1.5 text-[12px] font-mono text-c-text disabled:opacity-50"
            />
          </label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={() => submit('pin')}
          disabled={busy}
          className="rounded-md bg-c-success px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
        >
          Pin &amp; proceed
        </button>
        <button
          onClick={() => submit('deny')}
          disabled={busy}
          className="rounded-md border border-c-danger/50 px-3 py-1.5 text-[12px] font-semibold text-c-danger disabled:opacity-50"
        >
          Deny
        </button>
      </div>
    </div>
  )
}

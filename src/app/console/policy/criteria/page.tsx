'use client'

import { useCallback, useEffect, useState } from 'react'
import { useControlPlane } from '@/lib/console/controlPlane'
import {
  getTierPolicy, updateTierPolicy, AuthorityError, PolicyLooseningError,
  type TierPolicyView, type TierPolicyWire,
} from '@/lib/console/api'
import { cn } from '@/lib/utils'

/**
 * Policy automation criteria — the org's consequence-tier policy.
 *
 * Every action an agent can take is classified into a tier (read, write, financial,
 * destructive, security, …). The tier decides how hard the action is guarded: free,
 * ordered after its predecessors, value-bound, or held for a person. This policy is also
 * the floor every registered workflow is checked against, so loosening it is never a side
 * effect: the Authority refuses a loosening edit until it is explicitly confirmed.
 */
const EVIDENCE: { key: string; label: string }[] = [
  { key: 'unobserved', label: 'Never seen in a run' },
  { key: 'observed_untrusted', label: 'Seen, not yet trusted' },
  { key: 'observed_trusted', label: 'Seen and trusted' },
]

const STRENGTH_LABEL: Record<string, string> = {
  free: 'Free',
  ordered: 'Ordered',
  value_bound: 'Value-bound',
  approval: 'Human approval',
}

export default function PolicyCriteriaPage() {
  const { currentContext } = useControlPlane()
  const [view, setView] = useState<TierPolicyView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!currentContext) return
    try {
      setView(await getTierPolicy(currentContext))
      setError(null); setUnsupported(false)
    } catch (e) {
      if (e instanceof AuthorityError && e.status === 404) setUnsupported(true)
      else setError(e instanceof Error ? e.message : String(e))
    }
  }, [currentContext])

  useEffect(() => { void load() }, [load])

  if (!currentContext) {
    return <div className="p-6 text-c-text-2 text-sm">Connect a control plane to see its policy.</div>
  }

  const pol = view?.policy
  const tiers = pol ? [...pol.tiers].sort((a, b) => a.rank - b.rank) : []

  return (
    <div className="max-w-5xl mx-auto px-6 py-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-mono tracking-wider uppercase text-c-text-3 mb-1">Policy</p>
          <h1 className="text-[20px] font-semibold text-c-text tracking-tight">Policy automation criteria</h1>
          <p className="mt-1 text-[12.5px] text-c-text-2 max-w-2xl leading-relaxed">
            How each agent action is classified by consequence, and how hard each class is guarded.
            Every registered workflow is checked against this floor.
          </p>
        </div>
        {view && (
          <button onClick={() => { setNotice(null); setEditing(true) }}
            className="shrink-0 rounded-md px-3 py-1.5 text-[12.5px] font-medium text-white bg-c-accent hover:bg-c-accent-2">
            Edit policy
          </button>
        )}
      </div>

      {unsupported && (
        <div className="mt-6 rounded-md border border-c-border bg-c-surface p-4 text-[12.5px] text-c-text-2">
          The connected authority does not offer the policy API yet. It arrives with the next authority deployment.
        </div>
      )}
      {error && <div className="mt-4 p-2 text-[12px] text-c-danger bg-c-danger/10 rounded" role="alert">{error}</div>}
      {notice && <div className="mt-4 px-3 py-2 rounded-md border border-c-border bg-c-surface text-[12.5px] text-c-text-2" role="status">{notice}</div>}

      {view && pol && (
        <>
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-[12px] text-c-text-2">
            <span>Source: <span className="text-c-text">{view.source === 'org' ? `your organization (version ${view.version})` : 'auth51 default'}</span></span>
            <span>Unclassified actions: <span className="font-mono text-c-text">{pol.default_tier}</span></span>
            <span>Actions with unknown effects: at least <span className="font-mono text-c-text">{pol.unknown_floor}</span></span>
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-c-border">
            <table className="w-full text-[12px]">
              <thead className="bg-c-surface text-c-text-3">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Tier</th>
                  {EVIDENCE.map((e) => <th key={e.key} className="text-left font-medium px-3 py-2">{e.label}</th>)}
                  <th className="text-left font-medium px-3 py-2">Never weaker than</th>
                  <th className="text-left font-medium px-3 py-2">Value cap</th>
                  <th className="text-left font-medium px-3 py-2">Classified by</th>
                </tr>
              </thead>
              <tbody>
                {tiers.map((t) => (
                  <tr key={t.name} className="border-t border-c-border align-top">
                    <td className="px-3 py-2 font-mono font-semibold text-c-text">{t.name}</td>
                    {EVIDENCE.map((e) => (
                      <td key={e.key} className="px-3 py-2"><Strength s={t.guards[e.key] ?? t.floor} /></td>
                    ))}
                    <td className="px-3 py-2"><Strength s={t.floor} /></td>
                    <td className="px-3 py-2 font-mono text-c-text-2">
                      {pol.value_caps[t.name] !== undefined ? String(pol.value_caps[t.name]) : '—'}
                    </td>
                    <td className="px-3 py-2 text-c-text-2">
                      <Classifiers tags={t.tags} patterns={t.name_patterns} risks={t.risk_values} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11.5px] text-c-text-3 leading-relaxed">
            Read-like action names (<span className="font-mono">{pol.read_pattern}</span>) are classified by tags only.
            An action is trusted after it has been seen in {pol.min_support} clean run{pol.min_support === 1 ? '' : 's'}.
          </p>
        </>
      )}

      {editing && view && (
        <EditPolicyDialog
          current={view.policy}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setEditing(false); setView(saved)
            setNotice(saved.loosenings && saved.loosenings.length > 0
              ? `Saved as version ${saved.version}. Loosened: ${saved.loosenings.join('; ')}.`
              : `Saved as version ${saved.version}.`)
          }}
        />
      )}
    </div>
  )
}

function Strength({ s }: { s: string }) {
  const tone = s === 'approval' ? 'border-c-danger/40 text-c-danger'
    : s === 'value_bound' ? 'border-c-warning/50 text-c-warning'
    : s === 'ordered' ? 'border-c-accent/40 text-c-accent-2'
    : 'border-c-border text-c-text-3'
  return <span className={cn('inline-block text-[11px] px-1.5 py-0.5 rounded border whitespace-nowrap', tone)}>{STRENGTH_LABEL[s] ?? s}</span>
}

function Classifiers({ tags, patterns, risks }: { tags: string[]; patterns: string[]; risks: string[] }) {
  const parts: string[] = []
  if (tags.length) parts.push(`tags: ${tags.join(', ')}`)
  if (patterns.length) parts.push(`names: ${patterns.join(' | ')}`)
  if (risks.length) parts.push(`spec risk: ${risks.join(', ')}`)
  if (!parts.length) return <span className="text-c-text-3">default only</span>
  return <span className="font-mono text-[11px] break-words">{parts.join(' · ')}</span>
}

function EditPolicyDialog({ current, onClose, onSaved }: {
  current: TierPolicyWire
  onClose: () => void
  onSaved: (v: TierPolicyView) => void
}) {
  const { currentContext } = useControlPlane()
  const [text, setText] = useState(() => JSON.stringify(current, null, 2))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loosenings, setLoosenings] = useState<string[] | null>(null)

  const save = async (confirm: boolean) => {
    if (!currentContext) return
    let parsed: TierPolicyWire
    try {
      parsed = JSON.parse(text) as TierPolicyWire
    } catch (e) {
      setError(`Not valid JSON: ${e instanceof Error ? e.message : String(e)}`)
      return
    }
    setBusy(true); setError(null)
    try {
      onSaved(await updateTierPolicy(currentContext, parsed, confirm))
    } catch (e) {
      if (e instanceof PolicyLooseningError) setLoosenings(e.loosenings)
      else if (e instanceof AuthorityError && e.detail && typeof e.detail === 'object' && 'detail' in e.detail) {
        const d = (e.detail as { detail: unknown }).detail
        const errs = d && typeof d === 'object' && 'errors' in d ? (d as { errors: string[] }).errors : null
        setError(errs ? errs.join('\n') : JSON.stringify(d))
      } else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Edit policy"
        className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-c-surface border border-c-border rounded-xl shadow-2xl">
        <div className="px-5 pt-5 pb-3 border-b border-c-border">
          <h2 className="text-[16px] font-semibold text-c-text">Edit policy</h2>
          <p className="text-[12.5px] text-c-text-2 mt-1">
            The whole policy as JSON. Tightening saves directly. Loosening anything asks you to confirm first.
          </p>
        </div>
        <textarea value={text} onChange={(e) => { setText(e.target.value); setLoosenings(null); setError(null) }}
          spellCheck={false} aria-label="Policy JSON"
          className="flex-1 min-h-[360px] w-full resize-none px-5 py-3 bg-c-bg text-c-text font-mono text-[12px] leading-relaxed focus:outline-none" />
        {error && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-md border border-c-danger/30 bg-c-danger/5 text-[12px] text-c-danger whitespace-pre-wrap" role="alert">{error}</div>
        )}
        {loosenings && (
          <div className="mx-5 mt-3 px-3 py-2 rounded-md border border-c-warning/40 bg-c-warning/5 text-[12px]" role="alert">
            <div className="font-medium text-c-warning">This edit loosens existing guards</div>
            <ul className="mt-1 list-disc pl-5 text-c-text-2">{loosenings.map((l) => <li key={l}>{l}</li>)}</ul>
            <p className="mt-1 text-c-text-2">Actions in these tiers will be held less than they are now.</p>
          </div>
        )}
        <div className="px-5 py-3 mt-3 border-t border-c-border flex items-center justify-end gap-2">
          <button onClick={onClose} className="px-3 py-1.5 rounded-md text-[12.5px] text-c-text-2 hover:bg-c-surface-2">Cancel</button>
          {loosenings ? (
            <button onClick={() => save(true)} disabled={busy}
              className="px-3 py-1.5 rounded-md text-[12.5px] font-medium text-white bg-c-danger disabled:opacity-50">
              {busy ? 'Saving…' : 'Confirm and save'}
            </button>
          ) : (
            <button onClick={() => save(false)} disabled={busy}
              className="px-3 py-1.5 rounded-md text-[12.5px] font-medium text-white bg-c-accent hover:bg-c-accent-2 disabled:opacity-50">
              {busy ? 'Saving…' : 'Save'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

'use client'

import { useCallback, useEffect, useState } from 'react'
import { useControlPlane } from '@/lib/console/controlPlane'
import {
  listTrustedIssuers, getTrustedIssuerOptions, createTrustedIssuer, updateTrustedIssuer,
  deleteTrustedIssuer, testTrustedIssuerToken, listSetupAudit, formatRegisteredAt, AuthorityError,
  type TrustedIssuer, type TrustedIssuerInput, type TrustedIssuerOptions, type TokenTestResult,
  type SetupAuditEvent,
} from '@/lib/console/api'
import { SetupGate } from '@/components/console/SetupGate'
import { cn } from '@/lib/utils'

/**
 * Set up › Bring your own IdP › Trusted issuers.
 *
 * The organization's own identity providers (Okta, Entra ID, ForgeRock, Ping, Keycloak,
 * Auth0, Google Workspace, ...). Once added, the authority accepts that IdP's tokens and
 * exchanges them (RFC 8693) for auth51 tokens, always inside this organization, so agents
 * can act for people who are already signed in to the customer's own systems.
 *
 * Backed by the authority's /v1/trusted-issuers API; every change is written to the
 * setup audit log shown at the bottom. Owners and setup administrators only.
 */
export default function TrustedIssuersPage() {
  return (
    <SetupGate>
      <TrustedIssuers />
    </SetupGate>
  )
}

const SCOPE_LABELS: Record<string, string> = {
  'read:agents': 'Read agents, workflows and traces',
  'generate:intent-token': 'Run agents (mint intent tokens)',
  'register:intent': 'Register agents',
  'register:workflow': 'Register workflows',
  'approve:escalation': 'Approve held actions',
}

function TrustedIssuers() {
  const { currentContext: ctx } = useControlPlane()
  const [issuers, setIssuers] = useState<TrustedIssuer[]>([])
  const [options, setOptions] = useState<TrustedIssuerOptions | null>(null)
  const [history, setHistory] = useState<SetupAuditEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [loading, setLoading] = useState(true)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)

  const load = useCallback(async () => {
    if (!ctx) return
    setLoading(true)
    try {
      const [rows, opts, events] = await Promise.all([
        listTrustedIssuers(ctx), getTrustedIssuerOptions(ctx), listSetupAudit(ctx, 'trusted_issuer'),
      ])
      setIssuers(rows); setOptions(opts); setHistory(events)
      setError(null); setUnsupported(false)
    } catch (e) {
      if (e instanceof AuthorityError && e.status === 404) setUnsupported(true)
      else setError(message(e))
    } finally {
      setLoading(false)
    }
  }, [ctx])

  useEffect(() => { void load() }, [load])

  if (!ctx) {
    return <div className="p-6 text-c-text-2 text-sm">Connect an authority to manage trusted identity providers.</div>
  }

  const own = issuers.filter((i) => i.managed_by === 'organization')
  const system = issuers.filter((i) => i.managed_by === 'system')

  return (
    <div className="max-w-4xl mx-auto px-6 py-8">
      <p className="text-[11px] font-mono tracking-wider uppercase text-c-text-3 mb-1">Set up · Bring your own IdP</p>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-semibold text-c-text tracking-tight">Trusted issuers</h1>
          <p className="mt-1 text-[12.5px] text-c-text-2 max-w-2xl leading-relaxed">
            Identity providers your organization already uses. The authority accepts their tokens and exchanges
            them for auth51 tokens inside your organization, so agents can act for people already signed in to
            your systems. Tokens from these providers can never reach another organization.
          </p>
        </div>
        {!adding && !unsupported && (
          <button onClick={() => { setAdding(true); setEditing(null) }}
            className="shrink-0 px-3 py-1.5 rounded-md bg-c-accent text-white text-[12.5px] font-medium hover:opacity-90">
            Add identity provider
          </button>
        )}
      </div>

      {unsupported && (
        <div className="mt-6 rounded-md border border-c-border bg-c-surface p-4 text-[12.5px] text-c-text-2">
          The connected authority does not support trusted issuers yet. They arrive with the next authority deployment.
        </div>
      )}
      {error && <div className="mt-4 p-2 text-[12px] text-c-danger bg-c-danger/10 rounded" role="alert">{error}</div>}

      {adding && options && (
        <section className="mt-6 rounded-lg border border-c-border bg-c-surface p-4">
          <h2 className="text-[13.5px] font-semibold text-c-text">Add an identity provider</h2>
          <IssuerForm options={options} onCancel={() => setAdding(false)}
            onSave={async (input) => { await createTrustedIssuer(ctx, input); setAdding(false); await load() }}
            onTest={(token, input) => testTrustedIssuerToken(ctx, token, { config: input })} />
        </section>
      )}

      <section className="mt-6">
        <h2 className="text-[12px] font-semibold uppercase tracking-wider text-c-text-3">Your identity providers</h2>
        {!loading && !unsupported && own.length === 0 && (
          <p className="mt-2 text-[12.5px] text-c-text-2">
            None yet. Add your provider&apos;s issuer URL and the audience it puts in tokens for auth51; the keys are
            found automatically, or can be pasted in for air-gapped installs.
          </p>
        )}
        <div className="mt-2 space-y-3">
          {own.map((row) => editing === row.id && options ? (
            <section key={row.id} className="rounded-lg border border-c-accent/60 bg-c-surface p-4">
              <h3 className="text-[13px] font-semibold text-c-text">Edit {row.display_name || row.issuer}</h3>
              <IssuerForm options={options} existing={row} onCancel={() => setEditing(null)}
                onSave={async (input) => {
                  // Issuer and audience identify the configuration and can't change.
                  const change = { ...input } as Partial<TrustedIssuerInput>
                  delete change.issuer
                  delete change.expected_audience
                  await updateTrustedIssuer(ctx, row.id, change)
                  setEditing(null); await load()
                }}
                onTest={(token) => testTrustedIssuerToken(ctx, token, { id: row.id })} />
            </section>
          ) : (
            <IssuerCard key={row.id} row={row}
              onEdit={() => { setEditing(row.id); setAdding(false) }}
              onToggle={async () => { await updateTrustedIssuer(ctx, row.id, { enabled: !row.enabled }); await load() }}
              onDelete={async () => { await deleteTrustedIssuer(ctx, row.id); await load() }}
              onTest={(token) => testTrustedIssuerToken(ctx, token, { id: row.id })} />
          ))}
        </div>
      </section>

      {system.length > 0 && (
        <section className="mt-8">
          <h2 className="text-[12px] font-semibold uppercase tracking-wider text-c-text-3">Managed by auth51</h2>
          <p className="mt-1 text-[12px] text-c-text-2">Built in, so this console can sign you in to the authority. Can&apos;t be changed.</p>
          <div className="mt-2 space-y-3">
            {system.map((row) => <IssuerCard key={row.id} row={row} />)}
          </div>
        </section>
      )}

      {history.length > 0 && (
        <section className="mt-8">
          <h2 className="text-[12px] font-semibold uppercase tracking-wider text-c-text-3">Change history</h2>
          <ul className="mt-2 divide-y divide-c-border rounded-lg border border-c-border">
            {history.map((e) => (
              <li key={e.id} className="px-3 py-2 text-[12px] flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-c-text">
                  {describeAction(e)}
                </span>
                <span className="text-c-text-3">{e.actor_email || e.actor} · {formatRegisteredAt(e.at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

// ── one issuer ───────────────────────────────────────────────────────────────

function IssuerCard({ row, onEdit, onToggle, onDelete, onTest }: {
  row: TrustedIssuer
  onEdit?: () => void
  onToggle?: () => Promise<void>
  onDelete?: () => Promise<void>
  onTest?: (token: string) => Promise<TokenTestResult>
}) {
  const [confirming, setConfirming] = useState(false)
  const [testing, setTesting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const run = async (fn?: () => Promise<void>) => {
    if (!fn) return
    setBusy(true); setErr(null)
    try { await fn() } catch (e) { setErr(message(e)) } finally { setBusy(false); setConfirming(false) }
  }

  return (
    <div className={cn('rounded-lg border bg-c-bg p-3', row.enabled ? 'border-c-border' : 'border-c-border opacity-70')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-c-text">{row.display_name || new URL(row.issuer).host}</span>
            {!row.enabled && <Badge tone="muted">Disabled</Badge>}
            {row.managed_by === 'system' && <Badge tone="muted">auth51</Badge>}
            {row.require_client_auth && <Badge tone="ok">Requires API key</Badge>}
          </div>
          <div className="mt-0.5 font-mono text-[11.5px] text-c-text-2 break-all">{row.issuer}</div>
        </div>
        {row.editable && (
          <div className="flex items-center gap-1.5 text-[12px]">
            <SmallButton onClick={() => setTesting((t) => !t)}>Test a token</SmallButton>
            <SmallButton onClick={onEdit}>Edit</SmallButton>
            <SmallButton onClick={() => run(onToggle)} disabled={busy}>{row.enabled ? 'Disable' : 'Enable'}</SmallButton>
            {confirming ? (
              <>
                <SmallButton danger onClick={() => run(onDelete)} disabled={busy}>Confirm remove</SmallButton>
                <SmallButton onClick={() => setConfirming(false)}>Keep</SmallButton>
              </>
            ) : (
              <SmallButton danger onClick={() => setConfirming(true)}>Remove</SmallButton>
            )}
          </div>
        )}
      </div>

      <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5 text-[11.5px]">
        <Row label="Audience"><span className="font-mono">{row.expected_audience}</span></Row>
        <Row label="Keys">
          {row.keys_pasted
            ? <>pasted in{row.key_ids?.length ? <span className="font-mono text-c-text-3"> ({row.key_ids.join(', ')})</span> : null}</>
            : <span className="font-mono break-all">{row.jwks_uri}</span>}
        </Row>
        <Row label="May">{row.scopes.map((s) => SCOPE_LABELS[s] ?? s).join(' · ')}</Row>
        <Row label="User id">claim <span className="font-mono">{row.subject_claim}</span>, email from <span className="font-mono">{row.email_claim}</span></Row>
        {Object.keys(row.required_claims).length > 0 && (
          <Row label="Only tokens with">
            <span className="font-mono">{Object.entries(row.required_claims).map(([k, v]) => `${k}=${v}`).join(', ')}</span>
          </Row>
        )}
      </dl>
      {row.managed_by === 'organization' && (
        <p className="mt-1.5 text-[11px] text-c-text-3">
          Added by {row.created_by ?? 'unknown'} · {formatRegisteredAt(row.created_at)}
          {row.updated_by && row.updated_at ? ` · changed by ${row.updated_by} ${formatRegisteredAt(row.updated_at)}` : ''}
        </p>
      )}
      {err && <div className="mt-2 p-2 text-[12px] text-c-danger bg-c-danger/10 rounded" role="alert">{err}</div>}
      {testing && onTest && <TokenTester onTest={onTest} />}
    </div>
  )
}

// ── add / edit form ──────────────────────────────────────────────────────────

type KeySource = 'discover' | 'url' | 'paste'

function IssuerForm({ options, existing, onSave, onCancel, onTest }: {
  options: TrustedIssuerOptions
  existing?: TrustedIssuer
  onSave: (input: TrustedIssuerInput) => Promise<void>
  onCancel: () => void
  onTest: (token: string, input: TrustedIssuerInput) => Promise<TokenTestResult>
}) {
  const [name, setName] = useState(existing?.display_name ?? '')
  const [issuer, setIssuer] = useState(existing?.issuer ?? '')
  const [audience, setAudience] = useState(existing?.expected_audience ?? '')
  const [keySource, setKeySource] = useState<KeySource>(existing ? (existing.keys_pasted ? 'paste' : 'url') : 'discover')
  const [jwksUri, setJwksUri] = useState(existing?.jwks_uri ?? '')
  const [jwksText, setJwksText] = useState('')
  const [scopes, setScopes] = useState<string[]>(existing?.scopes ?? options.default_scopes)
  const [requireKey, setRequireKey] = useState(existing?.require_client_auth ?? true)
  const [subjectClaim, setSubjectClaim] = useState(existing?.subject_claim ?? 'sub')
  const [emailClaim, setEmailClaim] = useState(existing?.email_claim ?? 'email')
  const [required, setRequired] = useState(
    Object.entries(existing?.required_claims ?? {}).map(([k, v]) => `${k}=${v}`).join('\n'))
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [showTest, setShowTest] = useState(false)

  const build = (): TrustedIssuerInput => {
    const input: TrustedIssuerInput = {
      display_name: name.trim() || null,
      issuer: issuer.trim(),
      expected_audience: audience.trim(),
      scopes,
      require_client_auth: requireKey,
      subject_claim: subjectClaim.trim() || 'sub',
      email_claim: emailClaim.trim() || 'email',
      required_claims: parseRequired(required),
    }
    if (keySource === 'url') input.jwks_uri = jwksUri.trim()
    if (keySource === 'paste') {
      if (existing?.keys_pasted && !jwksText.trim()) return input  // keep the pasted keys
      try { input.jwks = JSON.parse(jwksText) } catch { throw new Error('Pasted keys are not valid JSON') }
    }
    if (keySource === 'discover' && existing) input.jwks_uri = null
    return input
  }

  const save = async () => {
    setSaving(true); setErr(null)
    try { await onSave(build()) } catch (e) { setErr(message(e)) } finally { setSaving(false) }
  }

  const field = 'mt-1 w-full rounded-md border border-c-border bg-c-bg px-2 py-1.5 text-[12.5px] text-c-text focus-visible:outline focus-visible:outline-1 focus-visible:outline-c-accent'
  const label = 'block text-[12px] font-medium text-c-text'
  const hint = 'mt-0.5 text-[11px] text-c-text-3'

  return (
    <div className="mt-3 space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Name
          <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Okta" />
        </label>
        <label className={label}>Issuer URL
          <input className={cn(field, 'font-mono')} value={issuer} disabled={!!existing}
            onChange={(e) => setIssuer(e.target.value)} placeholder="https://acme.okta.com/oauth2/default" />
          <span className={hint}>Exactly what your provider puts in the token&apos;s <span className="font-mono">iss</span>.</span>
        </label>
        <label className={label}>Audience
          <input className={cn(field, 'font-mono')} value={audience} disabled={!!existing}
            onChange={(e) => setAudience(e.target.value)} placeholder="api://auth51 or your client id" />
          <span className={hint}>The <span className="font-mono">aud</span> your provider issues for auth51. Issuer and audience can&apos;t change later.</span>
        </label>
      </div>

      <fieldset>
        <legend className={label}>Signing keys</legend>
        <div className="mt-1 flex flex-wrap gap-3 text-[12px] text-c-text-2">
          {([['discover', 'Find automatically'], ['url', 'Key URL'], ['paste', 'Paste keys']] as const).map(([v, l]) => (
            <label key={v} className="flex items-center gap-1.5">
              <input type="radio" name="keysource" checked={keySource === v} onChange={() => setKeySource(v)} />{l}
            </label>
          ))}
        </div>
        {keySource === 'discover' && <p className={hint}>Read from the provider&apos;s OpenID Connect discovery document.</p>}
        {keySource === 'url' && (
          <input className={cn(field, 'font-mono')} value={jwksUri} onChange={(e) => setJwksUri(e.target.value)}
            placeholder="https://acme.okta.com/oauth2/default/v1/keys" />
        )}
        {keySource === 'paste' && (
          <>
            <textarea className={cn(field, 'font-mono h-28')} value={jwksText} onChange={(e) => setJwksText(e.target.value)}
              placeholder={existing?.keys_pasted ? 'Leave empty to keep the current keys' : '{"keys": [ ... ]}'} />
            <p className={hint}>Public keys only, as a JWKS document. Use this when the authority can&apos;t reach your provider (air-gapped installs).</p>
          </>
        )}
        {!options.private_networks_allowed && keySource !== 'paste' && (
          <p className={hint}>Keys must be served over https from a public address.</p>
        )}
      </fieldset>

      <fieldset>
        <legend className={label}>People signed in through this provider may</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          {options.scopes.map((s) => (
            <label key={s} className="flex items-center gap-2 text-[12px] text-c-text-2">
              <input type="checkbox" checked={scopes.includes(s)}
                onChange={(e) => setScopes((cur) => e.target.checked ? [...cur, s] : cur.filter((x) => x !== s))} />
              {SCOPE_LABELS[s] ?? s}
            </label>
          ))}
        </div>
        <p className={hint}>Managing API keys and changing setup are never available through an external provider.</p>
      </fieldset>

      <label className="flex items-start gap-2 text-[12px] text-c-text-2">
        <input type="checkbox" className="mt-0.5" checked={requireKey} onChange={(e) => setRequireKey(e.target.checked)} />
        <span>
          <span className="text-c-text font-medium">Also require the app&apos;s auth51 API key</span>
          <span className="block text-[11px] text-c-text-3">Recommended. A stolen session token alone can&apos;t be exchanged; the app calling the authority must also present an API key from your organization.</span>
        </span>
      </label>

      <details className="text-[12px]">
        <summary className="cursor-pointer text-c-text-2 hover:text-c-text">Claims</summary>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <label className={label}>User id claim
            <input className={cn(field, 'font-mono')} value={subjectClaim} onChange={(e) => setSubjectClaim(e.target.value)} />
            <span className={hint}>Usually <span className="font-mono">sub</span>; Entra ID: <span className="font-mono">oid</span>.</span>
          </label>
          <label className={label}>Email claim
            <input className={cn(field, 'font-mono')} value={emailClaim} onChange={(e) => setEmailClaim(e.target.value)} />
          </label>
          <label className={cn(label, 'sm:col-span-2')}>Only accept tokens with
            <textarea className={cn(field, 'font-mono h-16')} value={required} onChange={(e) => setRequired(e.target.value)}
              placeholder={'hd=acme.com\ntid=00000000-0000-0000-0000-000000000000'} />
            <span className={hint}>One <span className="font-mono">claim=value</span> per line. Needed for shared issuers such as Google (<span className="font-mono">hd</span>) or multi-tenant Entra ID (<span className="font-mono">tid</span>).</span>
          </label>
        </div>
      </details>

      {err && <div className="p-2 text-[12px] text-c-danger bg-c-danger/10 rounded" role="alert">{err}</div>}

      <div className="flex flex-wrap items-center gap-2">
        <button onClick={save} disabled={saving || !issuer.trim() || !audience.trim() || scopes.length === 0}
          className="px-3 py-1.5 rounded-md bg-c-accent text-white text-[12.5px] font-medium disabled:opacity-50">
          {saving ? 'Saving…' : existing ? 'Save changes' : 'Add identity provider'}
        </button>
        <SmallButton onClick={() => setShowTest((t) => !t)}>Test a token first</SmallButton>
        <SmallButton onClick={onCancel}>Cancel</SmallButton>
      </div>
      {showTest && <TokenTester onTest={(token) => onTest(token, build())} />}
    </div>
  )
}

// ── test a token ─────────────────────────────────────────────────────────────

function TokenTester({ onTest }: { onTest: (token: string) => Promise<TokenTestResult> }) {
  const [token, setToken] = useState('')
  const [result, setResult] = useState<TokenTestResult | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async () => {
    setBusy(true); setErr(null); setResult(null)
    try { setResult(await onTest(token.trim())) } catch (e) { setErr(message(e)) } finally { setBusy(false) }
  }

  return (
    <div className="mt-3 rounded-md border border-c-border bg-c-surface p-3">
      <label className="block text-[12px] font-medium text-c-text">Token from your provider
        <textarea value={token} onChange={(e) => setToken(e.target.value)} spellCheck={false}
          className="mt-1 w-full h-20 rounded-md border border-c-border bg-c-bg px-2 py-1.5 font-mono text-[11px] text-c-text break-all" />
      </label>
      <p className="mt-0.5 text-[11px] text-c-text-3">Checked against this configuration only. Nothing is issued, saved or logged.</p>
      <button onClick={run} disabled={busy || token.trim().length < 10}
        className="mt-2 px-2.5 py-1 rounded-md border border-c-border text-[12px] text-c-text hover:bg-c-bg disabled:opacity-50">
        {busy ? 'Checking…' : 'Check token'}
      </button>
      {err && <div className="mt-2 p-2 text-[12px] text-c-danger bg-c-danger/10 rounded" role="alert">{err}</div>}
      {result && (
        <div className="mt-2 text-[12px]">
          {result.ok ? (
            <p className="text-c-success">
              Accepted. Signed in as <span className="font-mono">{result.subject}</span>
              {result.email ? <> ({result.email})</> : null}, with: {result.scopes.map((s) => SCOPE_LABELS[s] ?? s).join(' · ')}.
            </p>
          ) : (
            <p className="text-c-danger">Not accepted: {result.error}</p>
          )}
          {result.claims && (
            <details className="mt-1">
              <summary className="cursor-pointer text-c-text-2">Claims in the token</summary>
              <pre className="mt-1 max-h-60 overflow-auto rounded bg-c-bg p-2 font-mono text-[11px] text-c-text">
                {JSON.stringify(result.claims, null, 2)}
              </pre>
            </details>
          )}
        </div>
      )}
    </div>
  )
}

// ── small pieces ─────────────────────────────────────────────────────────────

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-c-text-3">{label}</dt>
      <dd className="text-c-text-2 min-w-0">{children}</dd>
    </div>
  )
}

function Badge({ tone, children }: { tone: 'ok' | 'muted'; children: React.ReactNode }) {
  return (
    <span className={cn('text-[10.5px] px-1.5 py-0.5 rounded border',
      tone === 'ok' ? 'border-c-success/40 text-c-success' : 'border-c-border text-c-text-3')}>
      {children}
    </span>
  )
}

function SmallButton({ children, onClick, disabled, danger }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; danger?: boolean
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={cn('px-2 py-1 rounded-md border text-[12px] disabled:opacity-50',
        danger ? 'border-c-danger/40 text-c-danger hover:bg-c-danger/10' : 'border-c-border text-c-text-2 hover:text-c-text')}>
      {children}
    </button>
  )
}

function parseRequired(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const i = line.indexOf('=')
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return out
}

function describeAction(e: SetupAuditEvent): string {
  const name = (e.after?.display_name || e.before?.display_name || e.after?.issuer || e.before?.issuer || `#${e.target_id}`) as string
  switch (e.action) {
    case 'trusted_issuer.create': return `Added ${name}`
    case 'trusted_issuer.delete': return `Removed ${name}`
    case 'trusted_issuer.update': {
      const changed = Object.keys(e.after ?? {}).filter(
        (k) => JSON.stringify(e.after?.[k]) !== JSON.stringify(e.before?.[k]))
      return `Changed ${name}${changed.length ? `: ${changed.join(', ').replace(/_/g, ' ')}` : ''}`
    }
    default: return `${e.action} ${name}`
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

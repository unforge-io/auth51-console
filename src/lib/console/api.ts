/**
 * Auth51 Authority API client.
 *
 * Talks directly from the browser to the customer's Control Plane
 * endpoint (cross-origin, CORS-enabled). Handles OAuth client_credentials
 * grant + JWT bearer auth on subsequent calls. Caches access tokens
 * in memory per (endpoint, client_id, audience, scope) tuple and
 * auto-refreshes 60s before expiry.
 */

import type { ControlPlaneContext } from './controlPlane'
import { MANAGED_AUDIENCE } from './managed'

// ── Domain types — match the shape returned by `/intent/agents/{app_id}` ──

export type Tool = {
  name: string
  signature: string
  description: string
  source_code: string | null
  is_agent: boolean
}

export type Registration = {
  app_id: string
  agent_id: string
  registration_id: string
  checksum: string
  prompt: string
  tools: Tool[]
  public_key: string | null
  registered_at: number // epoch ms
  version: string | null
}

// ── Token cache ──

type CachedToken = {
  access_token: string
  /** epoch ms when token expires */
  expiresAt: number
}

const tokenCache = new Map<string, CachedToken>()

/** Drop every cached token — called when the member switches org, since an
 *  exchanged token is bound to the org (tenant) it was minted for. */
export function clearTokenCache(): void {
  tokenCache.clear()
}

function cacheKey(endpoint: string, clientId: string, audience: string, scope: string): string {
  return `${endpoint}|${clientId}|${audience}|${scope}`
}

// ── Token minting ──

export class AuthorityError extends Error {
  constructor(message: string, public status?: number, public detail?: unknown) {
    super(message)
    this.name = 'AuthorityError'
  }
}

/**
 * Mint an access token via OAuth client_credentials.
 * Refreshes the in-memory cache. Returns the access token string.
 */
export async function mintToken(
  endpoint: string,
  clientId: string,
  clientSecret: string,
  audience: string,
  scope: string,
): Promise<string> {
  const url = `${endpoint.replace(/\/$/, '')}/oauth/token`
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    audience,
    scope,
  })

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })

  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Token mint failed (HTTP ${res.status})`, res.status, detail)
  }

  const data = await res.json() as { access_token: string; expires_in?: number; token_type?: string }
  const expiresIn = data.expires_in ?? 1800
  tokenCache.set(cacheKey(endpoint, clientId, audience, scope), {
    access_token: data.access_token,
    expiresAt: Date.now() + (expiresIn * 1000),
  })
  return data.access_token
}

/**
 * Exchange a Console session for a fresh Authority access token via
 * the server-side /api/cp/exchange route. Returns the access_token.
 * Cached in memory via the standard token cache.
 */
async function exchangeViaConsole(
  endpoint: string,
  audience: string,
  scope: string,
): Promise<string> {
  const res = await fetch('/api/cp/exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint, audience, scope }),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Token exchange failed (HTTP ${res.status})`, res.status, detail)
  }
  const data = await res.json() as { access_token: string; expires_in?: number }
  const expiresIn = data.expires_in ?? 1800
  tokenCache.set(cacheKey(endpoint, '__exchange__', audience, scope), {
    access_token: data.access_token,
    expiresAt: Date.now() + expiresIn * 1000,
  })
  return data.access_token
}

/**
 * Get a valid access token for the given Control Plane context.
 *
 * Resolution order:
 *   1. Cached token (from previous exchange) if still valid → return it
 *   2. Token exchange via Console server (production path) → uses Clerk session
 *   3. Static API key (legacy / dev fallback)
 *   4. OAuth client_credentials (dev/demo only — secrets in browser)
 */
export async function getAccessToken(
  ctx: ControlPlaneContext,
  scope = 'read:agents',
): Promise<string> {
  // A stored context may still carry the retired "idp.localhost" placeholder
  // (from an earlier build or the old ConnectDialog default). The authority's
  // trusted issuer expects the managed audience, so normalize it here rather
  // than sending a value the RFC 8693 exchange will reject.
  const audience = (!ctx.audience || ctx.audience === 'idp.localhost')
    ? MANAGED_AUDIENCE
    : ctx.audience

  // 1 — Check in-memory cache (keyed by either client_id OR __exchange__)
  for (const candidateKey of [
    cacheKey(ctx.endpoint, '__exchange__', audience, scope),
    ctx.clientId ? cacheKey(ctx.endpoint, ctx.clientId, audience, scope) : null,
  ].filter(Boolean) as string[]) {
    const cached = tokenCache.get(candidateKey)
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.access_token
  }

  // 2 — Production path: token exchange via Console (Clerk session required)
  try {
    return await exchangeViaConsole(ctx.endpoint, audience, scope)
  } catch (err) {
    // Fall through to legacy paths if exchange fails — the user is likely
    // in a dev/demo configuration where Clerk isn't set up or the Authority
    // doesn't yet support token exchange.
    if (!(ctx.apiKey || (ctx.clientId && ctx.clientSecret))) throw err
  }

  // 3 — Legacy: pasted bearer token
  if (ctx.apiKey) return ctx.apiKey

  // 4 — Legacy: client_credentials (browser-side secrets, dev only)
  if (ctx.clientId && ctx.clientSecret) {
    return mintToken(ctx.endpoint, ctx.clientId, ctx.clientSecret, audience, scope)
  }

  throw new AuthorityError('Unable to obtain access token. Sign in to the Console or configure credentials for this control plane.')
}

// ── Health check ──

export async function checkHealth(endpoint: string): Promise<boolean> {
  try {
    const url = `${endpoint.replace(/\/$/, '')}/health`
    const res = await fetch(url, { method: 'GET' })
    return res.ok
  } catch {
    return false
  }
}

// ── Agents ──

export async function listAgents(
  ctx: ControlPlaneContext,
  appId?: string,
): Promise<Registration[]> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/agents/${encodeURIComponent(app)}`
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Authorization': `Bearer ${token}` },
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Agents fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  const data = await res.json()
  // Authority shape: { "<app_id>": [Registration, ...] } — flatten to a list
  if (Array.isArray(data)) return data as Registration[]
  if (data && typeof data === 'object') {
    const values = Object.values(data) as Registration[][]
    return values.flat()
  }
  return []
}

// ── Workflows ──

export type WorkflowStepWire = {
  agent: string
  action: string
  scopes?: string[]
  dependencies?: string[]
  required?: boolean
  approval_gate?: boolean
  requires_approval?: boolean
  // Governance metadata (auth51-governance). `tier` is advisory on the wire — the
  // Authority validates against its OWN per-capability tier. `value_bounds` are the
  // authored value constraints the Authority resolves and freezes at mint.
  tier?: string | null
  value_bound?: boolean
  value_bounds?: ValueBoundWire[]
}

/** An authored value bound on a workflow step (auth51-governance `Bound.to_dict`). */
export type ValueBoundWire = {
  target: string
  op: string
  operand: Record<string, unknown>
  tier?: string
  provenance_floor?: string
}

export type WorkflowAck = { status: string; workflow_id: string }

export type WorkflowDefinitionWire = {
  workflow_id: string
  workflow_type?: 'dag' | string
  // Workflow-binding enforcement + control polarity (present since the Authority's
  // enforce-first / guarded work). Older Authorities may omit them.
  mode?: 'observe' | 'enforce'
  control?: 'strict' | 'guarded'
  steps: Record<string, WorkflowStepWire>
}

/**
 * List registered workflows for an app.
 *
 * Expected IDP endpoint shape: `GET /intent/workflows/{app_id}` returning
 *   `{ "<app_id>": [WorkflowDefinition, ...] }`
 * (same envelope pattern as /intent/agents/{app_id}).
 *
 * If the endpoint returns 404 the Authority hasn't shipped this yet —
 * the caller surfaces a friendly "coming online" placeholder rather than
 * a hard error.
 */
export async function listRegisteredWorkflows(
  ctx: ControlPlaneContext,
  appId?: string,
): Promise<WorkflowDefinitionWire[]> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/workflows/${encodeURIComponent(app)}`
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Authorization': `Bearer ${token}` },
  })
  if (res.status === 404) {
    throw new AuthorityError('endpoint_not_supported', 404)
  }
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Workflows fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  const data = await res.json()
  if (Array.isArray(data)) return data as WorkflowDefinitionWire[]
  if (data && typeof data === 'object') {
    const values = Object.values(data) as WorkflowDefinitionWire[][]
    return values.flat()
  }
  return []
}

/**
 * Register an AUTHORED workflow under an app at the Authority — the host-agnostic
 * path: it works for any app (a studio pack or a customer's own auth51-client app),
 * because it talks to the Authority, not to the workforce. Needs `register:workflow`.
 *
 * Versioned server-side: a first post is `registered`, an identical re-post is
 * `skipped`, a changed definition is `superseded` (a new version; the latest wins).
 * The Authority re-validates every step against its own tier floor and rejects a
 * workflow that frees a dangerous operation (HTTP 400, reasons in `detail`).
 */
export async function registerWorkflow(
  ctx: ControlPlaneContext,
  workflow: WorkflowDefinitionWire,
  appId?: string,
): Promise<WorkflowAck> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'register:workflow')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/register/workflow`
    + `?app_id=${encodeURIComponent(app)}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(workflow),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Workflow register failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as WorkflowAck
}

/** Deregister a workflow_id (all its versions) from an app at the Authority. Needs
 * `register:workflow`. Used by the registered-workflows management view. */
export async function deregisterWorkflow(
  ctx: ControlPlaneContext,
  workflowId: string,
  appId?: string,
): Promise<void> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'register:workflow')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/deregister/workflow`
    + `?workflow_id=${encodeURIComponent(workflowId)}&app_id=${encodeURIComponent(app)}`
  const res = await fetch(url, { method: 'POST', headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Workflow deregister failed (HTTP ${res.status})`, res.status, detail)
  }
}

export async function getAgent(
  ctx: ControlPlaneContext,
  agentId: string,
  appId?: string,
): Promise<Registration | null> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/agents/${encodeURIComponent(app)}/${encodeURIComponent(agentId)}`
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Authorization': `Bearer ${token}` },
  })
  if (res.status === 404) return null
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Agent fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  const data = await res.json()
  return data as Registration | null
}

// ── Self-serve API keys (oauth-clients) ──

export type ApiKey = {
  client_id: string
  display_name: string
  /** The App this key is bound to (its token carries this as the `app` claim).
   *  null for a legacy org-wide key. */
  app_id?: string | null
  allowed_scopes: string[]
  allowed_audiences: string[]
  is_active: boolean
  created_at: number
  /** Org member who created the key (keys are shared across the org). */
  created_by?: string | null
}

export type ApiKeyCreated = ApiKey & {
  /** Returned exactly once, at creation — never retrievable again. */
  client_secret: string
}

/**
 * Create a self-serve API key (OAuth client) in the signed-in customer's org.
 * Needs `manage:clients` (the console federation carries it). The returned
 * `client_secret` is shown once — surface it to the user immediately.
 */
export async function createApiKey(
  ctx: ControlPlaneContext,
  opts: { displayName: string; appId?: string; audiences?: string[]; scopes?: string[] },
): Promise<ApiKeyCreated> {
  const token = await getAccessToken(ctx, 'manage:clients')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/oauth-clients`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      display_name: opts.displayName,
      // Bind the key to an App so its token carries the `app` claim and the
      // intent path scopes to that app. Omit ⇒ legacy org-wide key.
      ...(opts.appId ? { app_id: opts.appId } : {}),
      audiences: opts.audiences ?? [],
      ...(opts.scopes ? { scopes: opts.scopes } : {}),
    }),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`API key creation failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as ApiKeyCreated
}

export async function listApiKeys(ctx: ControlPlaneContext): Promise<ApiKey[]> {
  const token = await getAccessToken(ctx, 'manage:clients')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/oauth-clients`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`API keys fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as ApiKey[]
}

export async function revokeApiKey(ctx: ControlPlaneContext, clientId: string): Promise<void> {
  const token = await getAccessToken(ctx, 'manage:clients')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/oauth-clients/${encodeURIComponent(clientId)}`
  const res = await fetch(url, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`API key revoke failed (HTTP ${res.status})`, res.status, detail)
  }
}

// ── Apps (first-class applications under an org) ──

export type App = {
  app_id: string
  display_name: string
  description?: string | null
  created_at: number
}

/**
 * List the org's Apps. An App is the namespace agents/workflows register under
 * and the unit an API key is scoped to. Any role may list them (`read:agents`).
 */
export async function listApps(ctx: ControlPlaneContext): Promise<App[]> {
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/apps`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Apps fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as App[]
}

/**
 * Create an App under the signed-in org. The server generates a unique,
 * readable `app_id` from the display name unless one is supplied.
 */
export async function createApp(
  ctx: ControlPlaneContext,
  opts: { displayName: string; description?: string; appId?: string },
): Promise<App> {
  const token = await getAccessToken(ctx, 'manage:clients')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/apps`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      display_name: opts.displayName,
      ...(opts.description ? { description: opts.description } : {}),
      ...(opts.appId ? { app_id: opts.appId } : {}),
    }),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`App creation failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as App
}

// ── Audit (decisions) ──

export type DecisionEvent = {
  id: number
  kind: string           // mint | verify | deny | token_exchange | oauth_token | escalate
  outcome: string        // allow | deny
  anchor: string | null
  reason: string | null
  agent_id: number | null
  claims: Record<string, unknown> | null
  created_at: number     // epoch ms
}

export async function listDecisions(
  ctx: ControlPlaneContext,
  opts: { appId?: string; limit?: number; before?: number } = {},
): Promise<DecisionEvent[]> {
  const app = opts.appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const params = new URLSearchParams()
  if (opts.limit) params.set('limit', String(opts.limit))
  if (opts.before) params.set('before', String(opts.before))
  const qs = params.toString() ? `?${params.toString()}` : ''
  const url = `${ctx.endpoint.replace(/\/$/, '')}/decisions/${encodeURIComponent(app)}${qs}`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (res.status === 404) return []  // no such app yet in this org → empty feed
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Audit fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as DecisionEvent[]
}

// ── Grants ──

export type GrantView = {
  app_id: string
  agent_id: string
  version: number
  allowed_scopes: string[]
  step_up_scopes: string[]
  mode: string           // observe | enforce
  source: string         // seed | calibration | jit | manual
  expires_at?: number | null
}

export async function listGrants(
  ctx: ControlPlaneContext,
  appId?: string,
): Promise<GrantView[]> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/grants/${encodeURIComponent(app)}`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (res.status === 404) return []
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Grants fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as GrantView[]
}

// ── Workload identities (keyless bindings) ──

export type WorkloadBinding = {
  id: number
  provider: 'aws' | 'oidc'
  display_name: string
  aws_account_id?: string | null
  aws_role_name?: string | null
  aws_role_id?: string | null
  oidc_issuer?: string | null
  oidc_subject?: string | null
  allowed_scopes: string[]
  allowed_audiences: string[]
  is_active: boolean
  created_at: number
}

export async function listWorkloadBindings(ctx: ControlPlaneContext): Promise<WorkloadBinding[]> {
  const token = await getAccessToken(ctx, 'manage:clients')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/workload-identity`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Workload bindings fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as WorkloadBinding[]
}

export async function createWorkloadBinding(
  ctx: ControlPlaneContext,
  opts: {
    provider: 'aws' | 'oidc'
    displayName: string
    awsAccountId?: string
    awsRoleName?: string
    awsRoleId?: string
    oidcIssuer?: string
    oidcSubject?: string
    audiences?: string[]
  },
): Promise<WorkloadBinding> {
  const token = await getAccessToken(ctx, 'manage:clients')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/workload-identity`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: opts.provider,
      display_name: opts.displayName,
      aws_account_id: opts.awsAccountId,
      aws_role_name: opts.awsRoleName,
      aws_role_id: opts.awsRoleId,
      oidc_issuer: opts.oidcIssuer,
      oidc_subject: opts.oidcSubject,
      audiences: opts.audiences ?? [],
    }),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Workload binding create failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as WorkloadBinding
}

export async function deleteWorkloadBinding(ctx: ControlPlaneContext, id: number): Promise<void> {
  const token = await getAccessToken(ctx, 'manage:clients')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/workload-identity/${id}`
  const res = await fetch(url, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Workload binding delete failed (HTTP ${res.status})`, res.status, detail)
  }
}

// ── Discovered agents (import → run → approve) ──
// The Authority holds only a REFERENCE trigger (agent_id + checksum) captured at
// the denied mint; the CONTENT (prompt/tools) lives in the separate
// auth51-discovery service (DESIGN §5b). The console joins the two by checksum,
// and Approve fires the normal /intent/register/agent — content's one sanctioned
// path into the Authority (which then auto-resolves the trigger).

const DISCOVERY_URL =
  process.env.NEXT_PUBLIC_AUTH51_DISCOVERY_URL ?? 'https://discovery.auth51.com'

export type DiscoveredTrigger = {
  agent_id: string
  app_id: string | null
  checksum: string
  source: string
  seen_count: number
  status: string
  first_seen_at: number
  last_seen_at: number | null
}

export type Proposal = {
  agent_id: string
  app_id: string | null
  checksum: string
  prompt: string
  tools: Record<string, unknown>[]
  configuration: Record<string, unknown>
  status: string
  first_seen_at: number
  last_seen_at: number
}

export async function listDiscovered(
  ctx: ControlPlaneContext,
  appId?: string,
): Promise<DiscoveredTrigger[]> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/discovered/${encodeURIComponent(app)}`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (res.status === 404) return []
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Discovered fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as DiscoveredTrigger[]
}

export async function dismissDiscovered(
  ctx: ControlPlaneContext,
  agentId: string,
  appId?: string,
): Promise<void> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'register:intent')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/discovered/${encodeURIComponent(app)}/${encodeURIComponent(agentId)}`
  const res = await fetch(url, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Dismiss failed (HTTP ${res.status})`, res.status, detail)
  }
}

/** List the org's pending proposals straight from auth51-discovery. This is the
 * PRIMARY source of "discovered agents": the embed pushes a proposal at the LLM
 * egress the moment it sees an unregistered agent — no governed call, no
 * `audiences`, no mint required. (The Authority's reference trigger, from a
 * denied mint, is a secondary signal we can layer on later.) The exchanged
 * Authority token authenticates — discovery trusts the Authority's JWKS. */
export async function listProposals(
  ctx: ControlPlaneContext,
  appId?: string,
): Promise<Proposal[]> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${DISCOVERY_URL.replace(/\/$/, '')}/v1/proposals/${encodeURIComponent(app)}`
  try {
    const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
    if (!res.ok) return []
    return await res.json() as Proposal[]
  } catch {
    return [] // discovery unreachable ⇒ empty list, page still renders
  }
}

/** Fetch the proposal content for one trigger from auth51-discovery (joined by
 * checksum). The same exchanged Authority token authenticates — discovery is a
 * resource server trusting the Authority's JWKS. Null = no content proposed yet
 * (bare mint sighting; the client hasn't pushed components). */
export async function getProposal(
  ctx: ControlPlaneContext,
  checksum: string,
  appId?: string,
): Promise<Proposal | null> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${DISCOVERY_URL.replace(/\/$/, '')}/v1/proposals/${encodeURIComponent(app)}/by-checksum/${encodeURIComponent(checksum)}`
  try {
    const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
    if (!res.ok) return null
    return await res.json() as Proposal
  } catch {
    return null // discovery unreachable ⇒ triggers still render, just without content
  }
}

/** Retire a proposal in auth51-discovery once its agent is registered — by
 * checksum (rename-proof) so it never reappears in the pending list. Best-effort:
 * registration is the source of truth; if this fails the registered-agent filter
 * still hides it. */
export async function consumeProposal(
  ctx: ControlPlaneContext,
  checksum: string,
  appId?: string,
): Promise<void> {
  void appId
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${DISCOVERY_URL.replace(/\/$/, '')}/v1/proposals/consume`
  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ checksum }),
    })
  } catch { /* best-effort */ }
}

/** Approve: register the proposed agent via the Authority's normal registration
 * path. The Authority recomputes checksums and auto-resolves the trigger. */
export async function registerAgent(
  ctx: ControlPlaneContext,
  proposal: Proposal,
  appId?: string,
): Promise<{ agent_id: string; checksum: string }> {
  const app = proposal.app_id ?? appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'register:intent')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/register/agent`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      app_id: app,
      agent_components: {
        agent_id: proposal.agent_id,
        prompt_template: proposal.prompt,
        tools: proposal.tools,
        configuration: proposal.configuration,
      },
    }),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Registration failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as { agent_id: string; checksum: string }
}

/** Operator capability assignment (B3): SET an agent's standing grant to `scopes`
 * — the human-review decision that makes a discovery-registered agent (empty
 * grant) a working governed agent. `replace` sets exactly `scopes`; false unions. */
export async function assignGrant(
  ctx: ControlPlaneContext,
  agentId: string,
  scopes: string[],
  opts?: { appId?: string; replace?: boolean; stepUp?: string[]; mode?: 'observe' | 'enforce' },
): Promise<GrantView> {
  const app = opts?.appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'register:intent')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/grants/assign`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      app_id: app, agent_id: agentId, scopes, replace: opts?.replace ?? true,
      ...(opts?.stepUp !== undefined ? { step_up_scopes: opts.stepUp } : {}),
      ...(opts?.mode ? { mode: opts.mode } : {}),
    }),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Grant assign failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as GrantView
}

/** Deregister an agent: remove its registration(s) + capability grant from the
 * Authority (org + app scoped). Used to clean up mis-registered agents — e.g. a
 * discovery-path registration that carries no `a51:rs` grant, so its governed RS
 * calls always deny. After removing, register the pack via "Register on save"
 * (which attaches each tool's op scope) so the agent gets a real grant. */
export async function unregisterAgent(
  ctx: ControlPlaneContext,
  agentId: string,
  appId?: string,
): Promise<{ deregistered: string; removed_registrations: number; removed_grants: number }> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'register:intent')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/agent/${encodeURIComponent(agentId)}?app_id=${encodeURIComponent(app)}`
  const res = await fetch(url, { method: 'DELETE', headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Unregister failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as { deregistered: string; removed_registrations: number; removed_grants: number }
}

export type ChecksumPreview = {
  agent_id: string
  checksum: string        // canonical stored value (== checksum_v2)
  checksum_v1: string
  checksum_v2: string
  checksum_v3: string
  checksum_v4: string
  checksum_v5: string
  already_registered: boolean
}

/** Preview: compute the exact checksums (v1–v5) a registration WOULD seal,
 * without writing anything. Same inputs as registerAgent — lets the operator
 * see the identity (and any A2 collision) before approving. Read-only. */
export async function previewChecksums(
  ctx: ControlPlaneContext,
  proposal: Proposal,
  appId?: string,
): Promise<ChecksumPreview> {
  const app = proposal.app_id ?? appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/intent/register/agent/preview`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      app_id: app,
      agent_components: {
        agent_id: proposal.agent_id,
        prompt_template: proposal.prompt,
        tools: proposal.tools,
        configuration: proposal.configuration,
      },
    }),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Checksum preview failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as ChecksumPreview
}

// ── Utilities ──

/** Group registrations by their `agent_id` prefix (e.g. "T1*" -> threat 1) */
export function groupByThreat(agents: Registration[]): { main: Registration[]; byThreat: Record<string, Registration[]> } {
  const main: Registration[] = []
  const byThreat: Record<string, Registration[]> = {}
  for (const a of agents) {
    const m = a.agent_id.match(/^T(\d+)/)
    if (m) {
      const key = `T${m[1]}`
      byThreat[key] = byThreat[key] ?? []
      byThreat[key].push(a)
    } else {
      main.push(a)
    }
  }
  return { main, byThreat }
}

export function shortChecksum(s: string, len = 8): string {
  return s ? s.slice(0, len) : ''
}

export function formatRegisteredAt(ms: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const now = Date.now()
  const diff = now - ms
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}


// ── Executions (console visibility for any auth51 client) ───────────────────
// Every governed run — studio or a custom app that only imported the client —
// opens an execution and mints at the Authority, so these surface custom apps
// with their governance decisions and (client-exported) trace spans.

export type ExecutionSummary = {
  execution_id: string
  workflow_id?: string | null
  status: string
  mode: string
  created_at: number
  /** Human gates this run is waiting on right now (0 when none / an older Authority). */
  pending_gates?: number
}

/**
 * A run waiting on a person: a step the Authority held for a human approval or a value
 * pin. Recorded by the Authority for ANY client, so the same controls work for a studio
 * pack and for a customer's own auth51-client app.
 */
export type ExecutionGate = {
  execution_id: string
  step: string
  kind: 'approval' | 'value_pin' | string
  status: 'pending' | 'approved' | 'pinned' | 'denied' | string
  agent_id: string
  action: string
  /** value_pin: the parameters a person must confirm. */
  targets: string[]
  /** The arguments the agent attempted — what the person is being asked to allow. */
  proposed?: Record<string, unknown> | null
  reason: string
  decided_by?: string | null
  decided_at?: number | null
  created_at: number
}

export type ExecutionTrace = {
  execution_id: string
  app_id: string
  workflow_id?: string | null
  status: string
  mode: string
  created_at: number
  decisions: Array<{
    kind: string
    outcome: string
    reason?: string | null
    agent_id?: number | null
    claims?: Record<string, unknown> | null
    created_at: number
  }>
  spans: Array<Record<string, unknown>>
  /** The human gates this run hit, pending and decided (absent on an older Authority). */
  gates?: ExecutionGate[]
}

async function postGovernance(
  ctx: ControlPlaneContext,
  path: string,
  body: Record<string, unknown>,
  what: string,
): Promise<Record<string, unknown>> {
  // The approver scope: the verdict is attributed to the signed-in person.
  const token = await getAccessToken(ctx, 'approve:escalation')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/v1/governance/${path}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`${what} failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as Record<string, unknown>
}

/**
 * Approve or deny a run's held step. Recorded at the Authority against the run + step;
 * the waiting agent — wherever it runs — picks the verdict up and carries on or stops.
 */
export async function recordApproval(
  ctx: ControlPlaneContext,
  executionId: string,
  step: string,
  decision: 'approve' | 'deny',
  appId?: string,
): Promise<Record<string, unknown>> {
  return postGovernance(ctx, 'approval', {
    app_id: appId ?? ctx.appId ?? 'Patchet', execution_id: executionId, step, decision,
  }, 'Approval')
}

/**
 * Pin (or deny) the value(s) of a run's value-bound step. The pinned values are what the
 * Authority freezes into the token; an action that later uses different values is denied.
 */
export async function recordValuePin(
  ctx: ControlPlaneContext,
  executionId: string,
  step: string,
  pins: Record<string, unknown>,
  decision: 'pin' | 'deny',
  appId?: string,
): Promise<Record<string, unknown>> {
  return postGovernance(ctx, 'value-pin', {
    app_id: appId ?? ctx.appId ?? 'Patchet', execution_id: executionId, step, pins, decision,
  }, 'Value pin')
}

export async function listExecutions(
  ctx: ControlPlaneContext,
  appId?: string,
): Promise<ExecutionSummary[]> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  // NB: the executions router is mounted ONLY at /v1 (unlike the intent routes, which
  // are dual-mounted at both /intent and /v1/intent). ctx.endpoint is the bare
  // authority base, so we add the /v1 prefix here or the read 404s while spans post
  // fine to /v1/executions/{eid}/spans.
  const url = `${ctx.endpoint.replace(/\/$/, '')}/v1/executions/${encodeURIComponent(app)}`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Executions fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return (await res.json()) as ExecutionSummary[]
}

export async function getExecutionTrace(
  ctx: ControlPlaneContext,
  executionId: string,
  appId?: string,
): Promise<ExecutionTrace> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/v1/executions/${encodeURIComponent(app)}/${encodeURIComponent(executionId)}/trace`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Trace fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return (await res.json()) as ExecutionTrace
}

// ── Governance / consequence tiers ──
// Operator control over each capability's consequence tier (auth51-governance step 5).
// The read is one call per app (composed server-side); writes are override / clear /
// confirm-lower. Reads use read:agents; writes use manage:clients. The /governance
// router is v1-only (like executions), so the /v1 prefix is explicit here.

export type ConsequenceCapability = {
  tool_ref: string
  agent_id: string
  effective_tier: string | null
  computed_tier: string | null
  pending_tier: string | null
  override_tier: string | null
  justification?: Record<string, unknown> | null
}

export type ConsequenceList = {
  app_id: string
  tiers: string[]                 // the org's tier vocabulary, ranked low → high
  capabilities: ConsequenceCapability[]
}

export async function listConsequences(
  ctx: ControlPlaneContext,
  appId?: string,
): Promise<ConsequenceList> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/v1/governance/${encodeURIComponent(app)}/consequences`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Consequences fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return (await res.json()) as ConsequenceList
}

// ── Policy automation criteria: the org's consequence-tier policy ──────────────

/** One consequence tier: how actions are classified into it and how hard it is guarded. */
export type TierRuleWire = {
  name: string
  rank: number
  /** Guard strength per evidence state: unobserved / observed_untrusted / observed_trusted. */
  guards: Record<string, string>
  /** The weakest guard the tier may ever have. */
  floor: string
  risk_values: string[]
  tags: string[]
  name_patterns: string[]
}

export type TierPolicyWire = {
  default_tier: string
  read_pattern: string
  min_support: number
  unknown_floor: string
  value_caps: Record<string, unknown>
  tiers: TierRuleWire[]
}

export type TierPolicyView = {
  source: 'default' | 'org'
  version: number
  policy: TierPolicyWire
  tiers_ranked: string[]
  default_policy: TierPolicyWire
  /** Present on an update: what the saved edit loosened (empty when it only tightened). */
  loosenings?: string[]
}

/** The org's governing consequence-tier policy (the shipped default until the org edits it). */
export async function getTierPolicy(ctx: ControlPlaneContext): Promise<TierPolicyView> {
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/v1/governance/policy`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Policy fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as TierPolicyView
}

/** Thrown when an edit loosens existing guards and was not confirmed. */
export class PolicyLooseningError extends Error {
  constructor(public loosenings: string[]) {
    super('This policy loosens existing guards')
    this.name = 'PolicyLooseningError'
  }
}

/**
 * Replace the org's policy. An edit that loosens anything is refused by the Authority
 * (HTTP 409) unless `confirmLoosening` is set; that refusal becomes a
 * `PolicyLooseningError` listing exactly what would be loosened.
 */
export async function updateTierPolicy(
  ctx: ControlPlaneContext,
  policy: TierPolicyWire,
  confirmLoosening = false,
): Promise<TierPolicyView> {
  // Admins (manage:clients) and setup administrators (manage:setup) may change
  // the policy; the authority grants whichever the person's role allows.
  const token = await getAccessToken(ctx, 'manage:clients manage:setup')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/v1/governance/policy`
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ policy, confirm_loosening: confirmLoosening }),
  })
  if (res.status === 409) {
    const body = await res.json().catch(() => ({})) as { detail?: { loosenings?: string[] } }
    throw new PolicyLooseningError(body.detail?.loosenings ?? [])
  }
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Policy update failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as TierPolicyView
}

// ── Tool inventory: non-MCP operations, live and in pipeline ───────────────────

/** A registered operation on a resource server the app touches. */
export type LiveTool = {
  rs_id: string
  method: string
  path: string
  operation_id?: string | null
  scope: string
  tier?: string | null
  /** Agents whose standing grant covers it. */
  granted_to: string[]
  /** Agents that may call it only after escalation (step-up). */
  escalation_for: string[]
  allowed: number
  denied: number
  last_used?: number | null
}

/** An operation agents tried that their grant does not cover. */
export type PipelineTool = {
  scope: string
  rs_id?: string | null
  method?: string | null
  path?: string | null
  /** Whether the operation is in the authority's catalog at all. */
  registered: boolean
  operation_id?: string | null
  tier?: string | null
  agents_tried: string[]
  granted_to: string[]
  attempts: number
  /** Attempts an observe-mode grant let through (they would be denied when enforcing). */
  allowed_in_observe: number
  last_seen: number
}

export type ToolInventory = {
  app_id: string
  live: LiveTool[]
  pipeline: PipelineTool[]
  window: number
  decisions_scanned: number
}

/** The app's non-MCP operations: registered ones (live) and ones tried outside a grant (pipeline). */
export async function getToolInventory(ctx: ControlPlaneContext, appId?: string): Promise<ToolInventory> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/v1/governance/${encodeURIComponent(app)}/tools`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Tool inventory fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  return await res.json() as ToolInventory
}

/** Human gates across every run of the app, newest first: the HITL inbox. */
export async function listAppGates(
  ctx: ControlPlaneContext,
  status: 'pending' | 'all' = 'pending',
  appId?: string,
): Promise<ExecutionGate[]> {
  const app = appId ?? ctx.appId ?? 'Patchet'
  const token = await getAccessToken(ctx, 'read:agents')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/v1/governance/${encodeURIComponent(app)}/gates`
    + `?status=${status}`
  const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Gates fetch failed (HTTP ${res.status})`, res.status, detail)
  }
  const body = await res.json() as { gates: ExecutionGate[] }
  return body.gates ?? []
}

async function _governancePost(
  ctx: ControlPlaneContext, path: string, body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const token = await getAccessToken(ctx, 'manage:clients')
  const url = `${ctx.endpoint.replace(/\/$/, '')}/v1/governance/${path}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    throw new AuthorityError(`Governance action failed (HTTP ${res.status})`, res.status, detail)
  }
  return (await res.json()) as Record<string, unknown>
}

export async function setTierOverride(
  ctx: ControlPlaneContext,
  opts: { toolRef: string; tier: string; agentId?: string; appId?: string },
): Promise<Record<string, unknown>> {
  const app = opts.appId ?? ctx.appId ?? 'Patchet'
  return _governancePost(ctx, 'tier-override', {
    app_id: app, tool_ref: opts.toolRef, tier: opts.tier, agent_id: opts.agentId ?? '',
  })
}

export async function clearTierOverride(
  ctx: ControlPlaneContext,
  opts: { toolRef: string; agentId?: string; appId?: string },
): Promise<Record<string, unknown>> {
  const app = opts.appId ?? ctx.appId ?? 'Patchet'
  return _governancePost(ctx, 'tier-override/clear', {
    app_id: app, tool_ref: opts.toolRef, agent_id: opts.agentId ?? '',
  })
}

export async function confirmTierLower(
  ctx: ControlPlaneContext,
  opts: { toolRef: string; agentId?: string; appId?: string },
): Promise<Record<string, unknown>> {
  const app = opts.appId ?? ctx.appId ?? 'Patchet'
  return _governancePost(ctx, 'confirm-lower', {
    app_id: app, tool_ref: opts.toolRef, agent_id: opts.agentId ?? '',
  })
}

// ── Set up › Trusted issuers (Phase 9, P9.2) ───────────────────────────────────
// An organization's own identity providers (Okta, Entra ID, ForgeRock, Ping,
// Keycloak, ...) whose tokens the authority accepts and exchanges for auth51
// tokens, always inside this organization. Reads need read:agents; changes need
// manage:setup, which only owners and setup administrators hold. v1-only routes.

export type TrustedIssuer = {
  id: number
  display_name: string | null
  issuer: string
  expected_audience: string
  jwks_uri: string | null
  keys_pasted: boolean
  key_ids: string[] | null
  scopes: string[]
  authority_audiences: string[]
  require_client_auth: boolean
  subject_claim: string
  email_claim: string
  required_claims: Record<string, string>
  enabled: boolean
  /** 'system' = managed by auth51 (read-only); 'organization' = yours. */
  managed_by: 'system' | 'organization'
  editable: boolean
  created_at: number
  updated_at: number | null
  created_by: string | null
  updated_by: string | null
}

export type TrustedIssuerInput = {
  display_name?: string | null
  issuer: string
  expected_audience: string
  jwks_uri?: string | null
  jwks?: Record<string, unknown> | null
  scopes?: string[]
  require_client_auth?: boolean
  subject_claim?: string
  email_claim?: string
  required_claims?: Record<string, string>
  enabled?: boolean
}

export type TrustedIssuerChange = Partial<Omit<TrustedIssuerInput, 'issuer' | 'expected_audience'>>

export type TrustedIssuerOptions = {
  scopes: string[]
  default_scopes: string[]
  authority_audiences: string[]
  private_networks_allowed: boolean
}

export type TokenTestResult =
  | { ok: true; subject: string; email?: string | null; tenant: string; scopes: string[]; claims: Record<string, unknown> }
  | { ok: false; error: string; claims?: Record<string, unknown> }

export type SetupAuditEvent = {
  id: number
  at: number
  actor: string
  actor_email: string | null
  action: string
  target_type: string
  target_id: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

async function authorityCall<T>(
  ctx: ControlPlaneContext,
  scope: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const token = await getAccessToken(ctx, scope)
  const res = await fetch(`${ctx.endpoint.replace(/\/$/, '')}${path}`, {
    method,
    headers: {
      'Authorization': `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let detail: unknown
    try { detail = await res.json() } catch { detail = await res.text() }
    const msg = detail && typeof detail === 'object' && 'detail' in detail && typeof (detail as { detail: unknown }).detail === 'string'
      ? (detail as { detail: string }).detail
      : `${method} ${path} failed (HTTP ${res.status})`
    throw new AuthorityError(msg, res.status, detail)
  }
  return (await res.json()) as T
}

export const listTrustedIssuers = (ctx: ControlPlaneContext) =>
  authorityCall<TrustedIssuer[]>(ctx, 'read:agents', 'GET', '/v1/trusted-issuers')

export const getTrustedIssuerOptions = (ctx: ControlPlaneContext) =>
  authorityCall<TrustedIssuerOptions>(ctx, 'read:agents', 'GET', '/v1/trusted-issuers/options')

export const createTrustedIssuer = (ctx: ControlPlaneContext, input: TrustedIssuerInput) =>
  authorityCall<TrustedIssuer>(ctx, 'manage:setup', 'POST', '/v1/trusted-issuers', input)

export const updateTrustedIssuer = (ctx: ControlPlaneContext, id: number, change: TrustedIssuerChange) =>
  authorityCall<TrustedIssuer>(ctx, 'manage:setup', 'PATCH', `/v1/trusted-issuers/${id}`, change)

export const deleteTrustedIssuer = (ctx: ControlPlaneContext, id: number) =>
  authorityCall<{ deleted: number }>(ctx, 'manage:setup', 'DELETE', `/v1/trusted-issuers/${id}`)

/** Check a token from the IdP against a saved (`id`) or draft (`config`) configuration.
 *  Mints nothing and records nothing. */
export const testTrustedIssuerToken = (
  ctx: ControlPlaneContext,
  token: string,
  target: { id: number } | { config: TrustedIssuerInput },
) => authorityCall<TokenTestResult>(ctx, 'manage:setup', 'POST', '/v1/trusted-issuers/test', { token, ...target })

export const listSetupAudit = (ctx: ControlPlaneContext, targetType?: string) =>
  authorityCall<SetupAuditEvent[]>(
    ctx, 'read:agents', 'GET',
    `/v1/setup/audit${targetType ? `?target_type=${encodeURIComponent(targetType)}` : ''}`,
  )

'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useControlPlane } from '@/lib/console/controlPlane'
import { useSidebarWidth, MIN_WIDTH, MAX_WIDTH } from '@/lib/console/sidebarWidth'
import { ControlPlaneSwitcher } from './ControlPlaneSwitcher'
import { useCanSetUp } from '@/lib/console/setupAccess'
import { cn } from '@/lib/utils'

/**
 * Sidebar — Linear-style. Tight, monochromatic, themed via CSS variables.
 *
 * Organised by LIFECYCLE (the "Auth51 Console UI" plan):
 *  - Overview, Studio, How auth51 works — for everyone
 *  - Administration
 *      In pipeline — what was seen but is not registered or governed yet
 *      In live operation — what is registered and enforced
 *      Policy — the criteria, how governance is generated, and how it is enforced
 *  - Security, Access
 *  - Set up — last, and only for setup administrators (see lib/console/setupAccess.ts):
 *    accounts, identity providers, the authority server, the base policy
 *
 * Every level collapses, section headings included, and remembers its state. A section
 * or group containing the current page is always shown open. A planned item opens a page
 * that says what it will show and what exists today, so there are no dead links.
 */

type NavItem = {
  label: string
  href?: string
  badge?: 'soon'
  count?: number
  /** Nested items (a collapsible group). A group may also have its own href. */
  children?: NavItem[]
  /** Other paths that should highlight this item (e.g. a run opened from it). */
  match?: string[]
}

type NavSection = {
  heading?: string
  items: NavItem[]
  /** Shown only to people allowed to run setup. */
  setupOnly?: boolean
}

const SECTIONS: NavSection[] = [
  {
    items: [
      { label: 'Overview', href: '/console' },
      { label: 'Studio', href: '/console/studio', match: ['/console/workforce'] },
      { label: 'How auth51 works', href: '/console/architecture' },
    ],
  },
  {
    heading: 'Administration',
    items: [
      { label: 'In pipeline', children: [
        { label: 'MCP registry', href: '/console/pipeline/mcp' },
        { label: 'Unregistered workflows', href: '/console/workflows/inferred' },
        { label: 'Unregistered agents', href: '/console/agents/discovered' },
        { label: 'Non-MCP tools', href: '/console/pipeline/tools' },
      ] },
      { label: 'In live operation', children: [
        { label: 'Workflows', children: [
          { label: 'Registered workflows', href: '/console/workflows/registered' },
          { label: 'Traces', href: '/console/executions' },
        ] },
        { label: 'Agents', href: '/console/agents/registered', children: [
          { label: 'Grants', href: '/console/agents/grants' },
        ] },
        { label: 'Non-MCP tools', href: '/console/live/tools' },
        { label: 'MCP servers', href: '/console/live/mcp' },
      ] },
      { label: 'Policy', children: [
        { label: 'Policy automation criteria', href: '/console/policy/criteria' },
        { label: 'Consequence tiers', href: '/console/security/policies' },
        { label: 'Generation', href: '/console/policy/generation' },
        { label: 'Enforcement', children: [
          { label: 'Automation', href: '/console/policy/enforcement' },
          { label: 'HITL control', href: '/console/policy/hitl' },
        ] },
      ] },
    ],
  },
  {
    heading: 'Security',
    items: [
      { label: 'Threats', href: '/console/security/threats' },
      { label: 'Audit log', href: '/console/security/audit' },
    ],
  },
  {
    heading: 'Access',
    items: [
      { label: 'Members', href: '/console/settings/members' },
      { label: 'API keys', href: '/console/settings/api-keys' },
      { label: 'Workload identities', href: '/console/settings/workload-identities' },
    ],
  },
  {
    heading: 'Set up',
    setupOnly: true,
    items: [
      { label: 'Account and identity', children: [
        { label: 'Account', children: [
          { label: 'Active Directory / Entra ID', href: '/console/setup/account/directory' },
          { label: 'Existing IdP as admin', href: '/console/setup/account/existing-idp' },
        ] },
        { label: 'Identity provider', children: [
          { label: 'auth51 IdP', children: [
            { label: 'Network boundary', href: '/console/setup/idp/network' },
          ] },
          { label: 'Bring your own IdP', children: [
            { label: 'Trusted issuer', href: '/console/setup/idp/trusted-issuer' },
          ] },
        ] },
        { label: 'Authority server', href: '/console/onboarding' },
        { label: 'Base policy', href: '/console/setup/base-policy' },
      ] },
    ],
  },
]

const FOOTER_ITEMS: NavItem[] = [
  { label: 'Settings', href: '/console/settings' },
]

export function Sidebar() {
  const groups = useClosedGroups()
  const { allowed: canSetUp } = useCanSetUp()
  const { width, setWidth } = useSidebarWidth()
  const [dragging, setDragging] = useState(false)
  const startX = useRef(0)
  const startW = useRef(0)

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      const dx = e.clientX - startX.current
      setWidth(startW.current + dx)
    }
    const onUp = () => setDragging(false)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [dragging, setWidth])

  return (
    <ClosedGroupsContext.Provider value={groups}>
    <aside
      style={{ width: `${width}px`, minWidth: MIN_WIDTH, maxWidth: MAX_WIDTH }}
      className="relative shrink-0 border-r border-c-border bg-c-bg flex flex-col"
    >
      {/* Brand mark + Control Plane switcher */}
      <div className="px-3 pt-3 pb-2 border-b border-c-border">
        <div className="flex items-center gap-2 px-2 py-1.5 mb-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-c-accent text-white text-[11px] font-bold">A</span>
          <span className="text-[13px] font-semibold text-c-text tracking-tight">Auth51</span>
          <span className="ml-auto text-[10px] font-mono text-c-text-3 uppercase tracking-wider">Console</span>
        </div>
        <ControlPlaneSwitcher />
      </div>

      {/* Nav sections */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
        {SECTIONS.filter((section) => !section.setupOnly || canSetUp).map((section, sIdx) => (
          <NavSectionBlock key={section.heading ?? `section-${sIdx}`} section={section} />
        ))}
      </nav>

      {/* Footer */}
      <div className="border-t border-c-border px-2 py-3">
        <ul className="space-y-0.5">
          {FOOTER_ITEMS.map((item) => (
            <NavNode key={item.label} item={item} depth={0} />
          ))}
        </ul>
      </div>

      {/* Resize handle — drag to change sidebar width */}
      <div
        onMouseDown={(e) => {
          startX.current = e.clientX
          startW.current = width
          setDragging(true)
        }}
        onDoubleClick={() => setWidth(256)}
        title="Drag to resize · double-click to reset"
        className={cn(
          'absolute top-0 right-0 h-full w-1 cursor-col-resize z-10',
          'hover:bg-c-accent/40 active:bg-c-accent',
          dragging && 'bg-c-accent',
        )}
      />
    </aside>
    </ClosedGroupsContext.Provider>
  )
}

function isActivePath(item: NavItem, pathname: string): boolean {
  const own = item.href ? pathname === item.href : false
  const extra = (item.match ?? []).some((m) => pathname === m || pathname.startsWith(m + '/'))
  return own || extra
}

function containsActive(item: NavItem, pathname: string): boolean {
  return isActivePath(item, pathname) || (item.children ?? []).some((c) => containsActive(c, pathname))
}

const OPEN_KEY = 'auth51.sidebar.closed'

function useClosedGroups() {
  const [closed, setClosed] = useState<Set<string>>(new Set())
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(OPEN_KEY)
      if (raw) setClosed(new Set(JSON.parse(raw) as string[]))
    } catch { /* storage unavailable: everything stays open */ }
  }, [])
  const toggle = (id: string) => setClosed((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id); else next.add(id)
    try { window.localStorage.setItem(OPEN_KEY, JSON.stringify([...next])) } catch { /* ignore */ }
    return next
  })
  return { closed, toggle }
}

const ClosedGroupsContext = createContext<ReturnType<typeof useClosedGroups> | null>(null)

function NavSectionBlock({ section }: { section: NavSection }) {
  const pathname = usePathname() ?? ''
  const groups = useContext(ClosedGroupsContext)
  if (!section.heading) {
    return (
      <ul className="space-y-0.5">
        {section.items.map((item) => <NavNode key={item.label} item={item} depth={0} />)}
      </ul>
    )
  }
  const id = `section:${section.heading}`
  const holdsCurrent = section.items.some((i) => containsActive(i, pathname))
  const open = holdsCurrent || !groups?.closed.has(id)
  return (
    <div>
      <button type="button" onClick={() => groups?.toggle(id)} aria-expanded={open}
        className="w-full flex items-center gap-1 px-2 mb-1.5 text-[10px] font-semibold tracking-wider uppercase text-c-text-3 hover:text-c-text-2 focus-visible:outline focus-visible:outline-1 focus-visible:outline-c-accent rounded">
        <svg viewBox="0 0 16 16" width="9" height="9" aria-hidden
          className={cn('transition-transform shrink-0', open ? 'rotate-90' : '')}>
          <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>{section.heading}</span>
      </button>
      {open && (
        <ul className="space-y-0.5">
          {section.items.map((item) => <NavNode key={item.label} item={item} depth={0} path={id} />)}
        </ul>
      )}
    </div>
  )
}

function NavNode({ item, depth, path = '' }: { item: NavItem; depth: number; path?: string }) {
  const pathname = usePathname() ?? ''
  const groups = useContext(ClosedGroupsContext)
  const id = `${path}/${item.label}`
  const hasChildren = !!item.children?.length
  // A group that contains the current page is always shown open.
  const open = !hasChildren || containsActive(item, pathname) || !groups?.closed.has(id)

  return (
    <li>
      <NavLink item={item} depth={depth} active={isActivePath(item, pathname)}
        expandable={hasChildren} open={open} onToggle={() => groups?.toggle(id)} />
      {hasChildren && open && (
        <ul className="space-y-0.5 mt-0.5">
          {item.children!.map((c) => <NavNode key={c.label} item={c} depth={depth + 1} path={id} />)}
        </ul>
      )}
    </li>
  )
}

function NavLink({ item, depth, active, expandable, open, onToggle }: {
  item: NavItem
  depth: number
  active: boolean
  expandable: boolean
  open: boolean
  onToggle: () => void
}) {
  const { currentContext } = useControlPlane()
  const disabled = item.badge === 'soon' || !currentContext

  const label = (
    <span className={cn(
      'group flex items-center gap-1.5 py-1.5 pr-2 rounded-md text-[13px] transition-colors',
      active
        ? 'bg-c-surface text-c-text font-medium'
        : 'text-c-text-2 hover:bg-c-surface hover:text-c-text',
      disabled && 'opacity-50 cursor-not-allowed hover:bg-transparent',
    )} style={{ paddingLeft: `${8 + depth * 12}px` }}>
      {expandable ? (
        <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggle() }}
          aria-label={open ? `Collapse ${item.label}` : `Expand ${item.label}`} aria-expanded={open}
          className="shrink-0 inline-flex h-4 w-4 items-center justify-center rounded text-c-text-3 hover:text-c-text focus-visible:outline focus-visible:outline-1 focus-visible:outline-c-accent">
          <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden
            className={cn('transition-transform', open ? 'rotate-90' : '')}>
            <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      ) : (
        <span className="shrink-0 w-4" aria-hidden />
      )}
      <span className="truncate flex-1">{item.label}</span>
      {item.count !== undefined && (
        <span className="text-[10px] font-mono text-c-text-3 px-1.5 py-0.5 rounded bg-c-surface-2">
          {item.count}
        </span>
      )}
      {item.badge === 'soon' && (
        <span className="text-[9px] font-medium tracking-wide uppercase text-c-text-3 px-1.5 py-0.5 rounded border border-c-border">
          Soon
        </span>
      )}
    </span>
  )

  if (disabled || !item.href) {
    // A pure group: the whole row toggles it.
    return expandable && !disabled
      ? <div role="button" tabIndex={0} onClick={onToggle}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } }}
          className="cursor-pointer select-none">{label}</div>
      : <div>{label}</div>
  }

  return (
    <Link href={item.href} className="block no-underline" aria-current={active ? 'page' : undefined}>{label}</Link>
  )
}

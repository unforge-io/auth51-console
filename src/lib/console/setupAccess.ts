'use client'

import { useAuth } from '@clerk/nextjs'

/**
 * Who may see and use Set up: the organization's owners and setup administrators.
 *
 * Roles are enforced by the authority (auth51-authority services/roles.py): at token
 * exchange a person's role caps what their session can do, and setup actions need the
 * `manage:setup` permission, which only these two roles hold. This hook only decides
 * what the console SHOWS, using the same role names.
 *
 * Clerk organization roles to create (Clerk dashboard → Roles & Permissions), keys
 * exactly as below; make `org:owner` the role given to an organization's creator:
 *
 *   org:owner · org:setup_admin · org:admin · org:approver · org:member · org:auditor
 *
 * Clerk's built-in `org:admin` and `org:member` keep working as admin and member.
 * A personal account (no organization) belongs to one person, its owner.
 */
export const SETUP_ROLES = ['org:owner', 'org:setup_admin'] as const

export function useCanSetUp(): { loaded: boolean; allowed: boolean } {
  const { isLoaded, orgId, orgRole } = useAuth()
  if (!isLoaded) return { loaded: false, allowed: false }
  if (!orgId) return { loaded: true, allowed: true }
  return { loaded: true, allowed: (SETUP_ROLES as readonly string[]).includes(orgRole ?? '') }
}

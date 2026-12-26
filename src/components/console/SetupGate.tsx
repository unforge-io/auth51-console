'use client'

import { useCanSetUp } from '@/lib/console/setupAccess'

/** Shows its children only to people allowed to run setup (see setupAccess.ts). */
export function SetupGate({ children }: { children: React.ReactNode }) {
  const { loaded, allowed } = useCanSetUp()
  if (!loaded) return null
  if (!allowed) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <p className="text-[11px] font-mono tracking-wider uppercase text-c-text-3 mb-2">Set up</p>
        <h1 className="text-[20px] font-semibold text-c-text tracking-tight">Set up is restricted</h1>
        <p className="mt-2 text-[13px] text-c-text-2 leading-relaxed">
          Setting up sign-in, trusted identity providers, the authority server and the base policy is
          limited to your organization&apos;s owners and setup administrators. Ask an owner to give you the
          Setup administrator role.
        </p>
      </div>
    )
  }
  return <>{children}</>
}

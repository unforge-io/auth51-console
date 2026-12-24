import Link from 'next/link'

/**
 * A menu destination that is planned but not built yet.
 *
 * Says plainly what the page will show and what exists today, instead of a dead link
 * or a vague "coming soon", and points to the closest thing that already works.
 */
export function PlannedPage({
  eyebrow,
  title,
  purpose,
  willShow,
  today,
  related,
}: {
  eyebrow: string
  title: string
  purpose: string
  willShow: string[]
  today: string
  related?: { label: string; href: string }[]
}) {
  return (
    <div className="max-w-2xl mx-auto px-6 py-14">
      <p className="text-[11px] font-mono tracking-wider uppercase text-c-text-3 mb-2">{eyebrow}</p>
      <h1 className="text-[22px] font-semibold text-c-text leading-tight tracking-tight">{title}</h1>
      <p className="mt-2 text-[13.5px] text-c-text-2 leading-relaxed">{purpose}</p>

      <div className="mt-6 rounded-lg border border-c-border bg-c-surface p-4">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-medium tracking-wide uppercase px-1.5 py-0.5 rounded border border-c-border text-c-text-3">
            Not built yet
          </span>
        </div>
        <h2 className="mt-3 text-[12px] font-semibold text-c-text">This page will show</h2>
        <ul className="mt-1.5 space-y-1 text-[12.5px] text-c-text-2 list-disc pl-5">
          {willShow.map((w) => <li key={w}>{w}</li>)}
        </ul>
        <h2 className="mt-4 text-[12px] font-semibold text-c-text">Today</h2>
        <p className="mt-1 text-[12.5px] text-c-text-2 leading-relaxed">{today}</p>
      </div>

      {related && related.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-2">
          {related.map((r) => (
            <Link key={r.href} href={r.href}
              className="rounded-md border border-c-border px-3 py-1.5 text-[12px] text-c-text-2 hover:border-c-accent hover:text-c-text no-underline">
              {r.label} →
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

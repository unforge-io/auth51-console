import { PlannedPage } from '@/components/console/PlannedPage'

export default function Page() {
  return (
    <PlannedPage
      eyebrow={"Policy · Enforcement"}
      title={"Automated enforcement"}
      purpose={"What the authority enforces on its own, without a person: identity checks, grants, workflow guards and value bounds, in observe or enforce mode."}
      willShow={["Each app's enforcement mode, and which workflows are enforcing or only observing", "Recent automated denials, grouped by reason", "Switching a workflow between observe and enforce"]}
      today={"All of this is enforced at mint today; the decisions appear in each run's trace and in the audit log. This summary page is next."}
      related={[{"label": "Traces", "href": "/console/executions"}, {"label": "Audit log", "href": "/console/security/audit"}, {"label": "HITL control", "href": "/console/policy/hitl"}]}
    />
  )
}

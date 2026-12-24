import { PlannedPage } from '@/components/console/PlannedPage'

export default function Page() {
  return (
    <PlannedPage
      eyebrow={"Policy"}
      title={"Policy generation"}
      purpose={"Derive governance from how your agents actually behave: grants from what each agent needs, workflow guards from observed runs."}
      willShow={["Proposed grants per agent, from its declared tools", "A proposed workflow guard per use case, mined from completed runs, with the high-consequence steps held for approval", "Review, edit and register in one place"]}
      today={"Grant derivation works for every app. Deriving workflow guards from runs works for studio packs, from a use case's page; doing it from any app's executions is on the roadmap (P8.4). Hand-written workflows can be registered under Registered workflows."}
      related={[{"label": "Registered workflows", "href": "/console/workflows/registered"}, {"label": "Grants", "href": "/console/agents/grants"}, {"label": "Studio", "href": "/console/studio"}]}
    />
  )
}

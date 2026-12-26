import { PlannedPage } from '@/components/console/PlannedPage'
import { SetupGate } from '@/components/console/SetupGate'

export default function Page() {
  return (
    <SetupGate>
      <PlannedPage
        eyebrow={"Set up"}
        title={"Base policy"}
        purpose={"Choose the starting governance policy for your organization: how agent actions are classified by consequence and how hard each class is guarded."}
        willShow={["Starting from the auth51 default or a stricter preset", "Value caps for financial actions", "A review of what the policy will hold for approval before you adopt it"]}
        today={"Every organization starts on the auth51 default policy. It can already be viewed and edited under Policy › Policy automation criteria."}
        related={[{"label": "Policy automation criteria", "href": "/console/policy/criteria"}]}
      />
    </SetupGate>
  )
}

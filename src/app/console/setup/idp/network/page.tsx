import { PlannedPage } from '@/components/console/PlannedPage'
import { SetupGate } from '@/components/console/SetupGate'

export default function Page() {
  return (
    <SetupGate>
      <PlannedPage
        eyebrow={"Set up · auth51 IdP"}
        title={"Network boundary"}
        purpose={"Limit where the auth51 identity provider can be reached from, when you use it rather than your own."}
        willShow={["The networks allowed to reach the identity provider (address ranges or private network links)", "What happens to a request from outside the boundary", "An audit history of boundary changes"]}
        today={"The auth51 identity provider is reachable from the internet. Network restrictions are planned."}
      />
    </SetupGate>
  )
}

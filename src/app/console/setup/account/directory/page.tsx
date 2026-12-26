import { PlannedPage } from '@/components/console/PlannedPage'
import { SetupGate } from '@/components/console/SetupGate'

export default function Page() {
  return (
    <SetupGate>
      <PlannedPage
        eyebrow={"Set up · Account"}
        title={"Active Directory / Entra ID"}
        purpose={"Connect your organization's directory so people sign in with their existing work accounts, and so the first administrator account comes from your directory."}
        willShow={["Connecting Microsoft Entra ID or an on-premises Active Directory", "Which directory groups map to console roles (setup administrator, admin, member)", "For self-hosted and air-gapped installs, this step runs before anyone can sign in"]}
        today={"Console sign-in uses the built-in auth51 accounts. Directory integration is planned."}
      />
    </SetupGate>
  )
}

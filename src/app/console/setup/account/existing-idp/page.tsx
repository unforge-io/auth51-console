import { PlannedPage } from '@/components/console/PlannedPage'
import { SetupGate } from '@/components/console/SetupGate'

export default function Page() {
  return (
    <SetupGate>
      <PlannedPage
        eyebrow={"Set up · Account"}
        title={"Existing IdP as admin account"}
        purpose={"Create the first administrator account from an identity provider you already run (Okta, Auth0, Google Workspace, and others)."}
        willShow={["Signing in the first administrator through your existing identity provider", "Promoting that account to setup administrator", "Inviting further administrators from the same provider"]}
        today={"The first administrator is created through the built-in auth51 sign-in."}
      />
    </SetupGate>
  )
}

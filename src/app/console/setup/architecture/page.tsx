import { PlannedPage } from '@/components/console/PlannedPage'

export default function Page() {
  return (
    <PlannedPage
      eyebrow={"Set up"}
      title={"How auth51 fits together"}
      purpose={"An animated walkthrough of the auth51 components and the path of one governed action: identity, intent token, resource check, audit."}
      willShow={["The authority, client, verifier and console, and what each one does", "One agent action animated end to end, from identity check to the resource server", "Where your own components plug in, starting with connecting your authority"]}
      today={"Connecting a control plane is on the Get started page."}
      related={[{"label": "Get started", "href": "/console/onboarding"}]}
    />
  )
}

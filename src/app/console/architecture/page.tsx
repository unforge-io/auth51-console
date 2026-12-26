import { PlannedPage } from '@/components/console/PlannedPage'

export default function Page() {
  return (
    <PlannedPage
      eyebrow={"auth51"}
      title={"How auth51 works"}
      purpose={"An animated walkthrough of the auth51 components and the path of one governed agent action, for everyone in your organization."}
      willShow={["The authority, client, verifier, discovery service and console, and what each one does", "One agent action animated end to end: identity check, intent token, resource check, audit", "Your own deployment drawn in: which authority you are connected to and which apps report to it"]}
      today={"Not built yet. The protocol and architecture pages on the public site describe the same components."}
      related={[{"label": "Overview", "href": "/console"}]}
    />
  )
}

import { PlannedPage } from '@/components/console/PlannedPage'

export default function Page() {
  return (
    <PlannedPage
      eyebrow={"Set up"}
      title={"Identity provider"}
      purpose={"Choose how people sign in to auth51 and how their identities are trusted: bring your organization's own identity provider, or use the auth51 identity provider."}
      willShow={["Bring your own IdP: register your provider as a trusted issuer (issuer URL, signing keys, expected audience) so its tokens are verified by signature", "Which scopes and audiences tokens from your provider may be exchanged for", "Use the auth51 IdP: the network boundary from which it may be reached", "An audit history of every change to trusted issuers"]}
      today={"Console sign-in federates into the authority through one built-in trusted issuer. Adding your own provider needs the trusted-issuer management API, which is on the roadmap (backlog item B6)."}
      related={[{"label": "Members", "href": "/console/settings/members"}, {"label": "Workload identities", "href": "/console/settings/workload-identities"}]}
    />
  )
}

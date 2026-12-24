import { PlannedPage } from '@/components/console/PlannedPage'

export default function Page() {
  return (
    <PlannedPage
      eyebrow={"Administration · In live operation"}
      title={"Registered tools (non-MCP)"}
      purpose={"The registered APIs and operations agents may call, with the consequence tier the authority assigned to each."}
      willShow={["Each resource server and its operations", "The consequence tier of each operation (read, write, financial, destructive, security) and why", "Overriding a tier, with a confirmation when the change lowers it"]}
      today={"The backend is ready: getToolInventory() in lib/console/api.ts returns each registered operation (`live`) with its tier, the agents granted it, and recent allow/deny counts. The page itself is being built."}
      related={[{"label": "Policy automation criteria", "href": "/console/policy/criteria"}]}
    />
  )
}

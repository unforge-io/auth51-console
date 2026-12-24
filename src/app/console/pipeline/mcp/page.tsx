import { PlannedPage } from '@/components/console/PlannedPage'

export default function Page() {
  return (
    <PlannedPage
      eyebrow={"Administration · In pipeline"}
      title={"MCP registry"}
      purpose={"The MCP servers your agents use, before they are registered and governed, and continuous monitoring of what they expose."}
      willShow={["Every MCP server seen in use, with the tools it exposes", "Changes to a server's tool list or tool descriptions over time", "Registering a server and its tools so they can be granted to agents"]}
      today={"The authority does not yet keep an inventory of MCP servers. Agents that call MCP tools are already governed per tool at mint."}
      related={[{"label": "Unregistered agents", "href": "/console/agents/discovered"}]}
    />
  )
}

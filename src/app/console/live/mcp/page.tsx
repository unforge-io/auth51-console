import { PlannedPage } from '@/components/console/PlannedPage'

export default function Page() {
  return (
    <PlannedPage
      eyebrow={"Administration · In live operation"}
      title={"MCP servers"}
      purpose={"Registered MCP servers and the tools each exposes, as governed in production."}
      willShow={["Each registered MCP server and its tools", "Which agents are granted each tool", "Usage and denials per tool"]}
      today={"Shares the MCP registry work under In pipeline, which is not built yet."}
      related={[{"label": "MCP registry", "href": "/console/pipeline/mcp"}]}
    />
  )
}

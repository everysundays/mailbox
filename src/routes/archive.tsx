import { createFileRoute } from "@tanstack/react-router"
import { ArchiveScreen } from "@/archive/archive-screen"
import { getMailSource } from "@/mail/index"
import { configuredSourceName } from "@/mail/source-name"

export const Route = createFileRoute("/archive")({
  loader: async () => {
    const sourceName = await configuredSourceName()
    try {
      return { summary: await getMailSource({}, sourceName).archiveSenders(), sourceName }
    } catch (cause) {
      throw new Error(`loading the archive senders from the ${sourceName} source failed`, { cause })
    }
  },
  component: ArchiveRoute,
})

function ArchiveRoute() {
  const { summary, sourceName } = Route.useLoaderData()
  return <ArchiveScreen initial={summary} source={getMailSource({}, sourceName)} />
}

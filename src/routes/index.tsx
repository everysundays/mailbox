import { createFileRoute } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"

export const Route = createFileRoute("/")({ component: Home })

export function Home() {
  return (
    <main className="flex min-h-svh flex-col gap-4 p-6">
      <h1 className="text-xl font-medium">mailbox</h1>
      <Button className="self-start">mailbox</Button>
    </main>
  )
}

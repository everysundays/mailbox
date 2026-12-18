import { createFileRoute, redirect } from "@tanstack/react-router"
import { CLEAR_PATH } from "@/nav/paths"

export const Route = createFileRoute("/archive")({
  beforeLoad: () => {
    throw redirect({ to: CLEAR_PATH, search: { view: "archive" } })
  },
})

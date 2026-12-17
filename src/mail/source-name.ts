import { createServerFn } from "@tanstack/react-start"
import { readMailSourceName } from "@/config"

export const configuredSourceName = createServerFn().handler(async () =>
  readMailSourceName()
)

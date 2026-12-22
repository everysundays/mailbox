import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { ASK_TIMEOUT_MS } from "./config"

const APP_BINARY_FOLDER = "/Applications/Tailscale.app/Contents/MacOS"
const PATH = `${process.env.PATH ?? ""}:${APP_BINARY_FOLDER}:/opt/homebrew/bin`

interface TailnetStatus {
  BackendState?: string
  Self?: { Online?: boolean }
}

export async function ownNetworkWorks() {
  try {
    const { stdout } = await promisify(execFile)(
      "tailscale",
      ["status", "--json", "--peers=false"],
      {
        env: { ...process.env, PATH, TAILSCALE_BE_CLI: "1" },
        timeout: ASK_TIMEOUT_MS,
      }
    )
    const { BackendState, Self } = JSON.parse(stdout) as TailnetStatus
    return BackendState === "Running" && Self?.Online === true
  } catch {
    return false
  }
}

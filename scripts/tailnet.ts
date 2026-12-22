import { execFileSync } from "node:child_process"

export function hostName() {
  const text = execFileSync(
    "tailscale",
    ["status", "--json", "--peers=false"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
  )
  const { Self } = JSON.parse(text) as { Self?: { DNSName?: string } }
  if (!Self?.DNSName) throw new Error("tailscale has no name for this machine")
  return Self.DNSName.replace(/\.$/, "")
}

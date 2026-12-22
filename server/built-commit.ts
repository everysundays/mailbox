import { execFileSync } from "node:child_process"

const UNKNOWN_COMMIT = "unknown"
const DESCRIBE_COMMIT = [
  "describe",
  "--always",
  "--dirty",
  "--abbrev=40",
  "--exclude=*",
]

export function builtCommit(folder: string) {
  try {
    return execFileSync("git", DESCRIBE_COMMIT, {
      cwd: folder,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return UNKNOWN_COMMIT
  }
}

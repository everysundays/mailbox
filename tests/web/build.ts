import { execFileSync } from "node:child_process"
import { VITE_BIN } from "./served-files"

export default function buildApp() {
  execFileSync(process.execPath, [VITE_BIN, "build"], { stdio: "ignore" })
}

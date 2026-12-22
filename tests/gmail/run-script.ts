import { spawn } from "node:child_process"

export interface ScriptExit {
  code: number | null
  signal: NodeJS.Signals | null
  stderr: string
}

export function runScript(script: string, args: Array<string>) {
  return new Promise<ScriptExit>((resolve) => {
    const child = spawn(process.execPath, ["--import", "tsx", script, ...args], {
      stdio: ["ignore", "ignore", "pipe"],
    })
    const stderr: Array<Buffer> = []
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk))
    child.on("close", (code, signal) =>
      resolve({ code, signal, stderr: Buffer.concat(stderr).toString("utf8") })
    )
  })
}

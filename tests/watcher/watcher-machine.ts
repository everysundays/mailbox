import { execFile } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { REPO } from "../web/served-files"

export const LABEL = "co.everysundays.mailbox.watcher"
const EXECUTABLE = 0o755

const FAKE_SSH = `#!/bin/sh
while [ "$1" = "-o" ]; do shift 2; done
echo "$1" >> "$FAKE_ROOT/ssh-machines"
exec env -i FAKE_ROOT="$FAKE_ROOT" HOME="$FAKE_ROOT/jingjork" PATH="$FAKE_ROOT/bin:/usr/bin:/bin" sh -c "$2"
`

const FAKE_LAUNCHCTL = `#!/bin/sh
echo "$1" >> "$FAKE_ROOT/launchctl"
case "$1" in
  print) [ -f "$FAKE_ROOT/loaded" ] || { echo "Could not find service" >&2; exit 113; } ;;
  bootstrap) cp "$3" "$FAKE_ROOT/loaded" ;;
  bootout) rm "$FAKE_ROOT/loaded" ;;
esac
`

const FAKE_TAILSCALE = `#!/bin/sh
cat "$FAKE_ROOT/tailscale.json"
`

const TAILNET_UP = { BackendState: "Running", Self: { Online: true, DNSName: "singkal.example.ts.net." } }

export interface Outcome {
  code: number
  output: string
}

export function makeWatcherMachine() {
  const root = mkdtempSync(path.join(os.tmpdir(), "mailbox-install-"))
  const at = (...parts: Array<string>) => path.join(root, ...parts)
  const env = {
    FAKE_ROOT: root,
    HOME: at("singkal"),
    PATH: `${at("bin")}${path.delimiter}${process.env.PATH ?? ""}`,
    MAILBOX_DATA_DIR: at("singkal", "data"),
  }
  const run = (program: string, args: Array<string>, extraEnv: Record<string, string> = {}) =>
    new Promise<Outcome>((resolve) => {
      execFile(program, args, { cwd: REPO, env: { ...env, ...extraEnv } }, (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code ?? -1) : 0, output: stdout + stderr })
      )
    })
  const setTailnet = (status: unknown) => writeFileSync(at("tailscale.json"), JSON.stringify(status))

  ;["bin", "singkal", "jingjork"].forEach((dir) => mkdirSync(at(dir)))
  Object.entries({ ssh: FAKE_SSH, launchctl: FAKE_LAUNCHCTL, tailscale: FAKE_TAILSCALE }).forEach(([name, content]) => {
    writeFileSync(at("bin", name), content)
    chmodSync(at("bin", name), EXECUTABLE)
  })
  writeFileSync(at("jingjork", ".zshrc"), `echo hello\nexport PATH="${at("node", "bin")}:$PATH"\n`)
  mkdirSync(at("node-of-today", "bin"), { recursive: true })
  symlinkSync(process.execPath, at("node-of-today", "bin", "node"))
  symlinkSync(at("node-of-today"), at("node"))
  setTailnet(TAILNET_UP)

  return {
    at,
    setTailnet,
    dataDir: env.MAILBOX_DATA_DIR,
    folder: at("jingjork", ".local", "share", "mailbox-watcher"),
    service: (action: string) => run(process.execPath, ["--import", "tsx", "scripts/watcher.ts", action]),
    runInstalled: ([program, ...args]: Array<string>, extraEnv: Record<string, string>) =>
      run(program, args, { HOME: at("jingjork"), ...extraEnv }),
    read: (...parts: Array<string>) => readFileSync(at(...parts), "utf8"),
    remove: () => rmSync(root, { recursive: true, force: true }),
  }
}

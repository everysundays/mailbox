import { execFile } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { REPO } from "../web/served-files"

const EXECUTABLE = 0o755

const FAKE_SSH = `#!/bin/sh
while [ "$1" = "-o" ]; do shift 2; done
echo "$1" >> "$FAKE_ROOT/ssh-machines"
if [ -f "$FAKE_ROOT/asleep" ]; then
  echo "ssh: connect to host $1 port 22: Operation timed out" >&2
  exit 255
fi
run() { env -i HOME="$FAKE_ROOT/jingjork" PATH=/usr/bin:/bin /bin/zsh -c "$1"; }
if [ -f "$FAKE_ROOT/cuts" ]; then head -c 1000 | run "$2"; else run "$2"; fi
`

export function makeBackupMachine() {
  const root = mkdtempSync(path.join(os.tmpdir(), "mailbox-backup-"))
  const at = (...parts: Array<string>) => path.join(root, ...parts)
  const folder = at("jingjork", ".local", "share", "mailbox-backup")
  const env = {
    FAKE_ROOT: root,
    PATH: `${at("bin")}${path.delimiter}${process.env.PATH ?? ""}`,
  }
  ;["bin", "jingjork"].forEach((dir) => mkdirSync(at(dir)))
  writeFileSync(at("bin", "ssh"), FAKE_SSH)
  chmodSync(at("bin", "ssh"), EXECUTABLE)
  const turn = (state: string) => (on: boolean) =>
    on ? writeFileSync(at(state), "") : rmSync(at(state), { force: true })

  return {
    at,
    env,
    folder,
    dataDir: at("data"),
    sleeps: turn("asleep"),
    cuts: turn("cuts"),
    calls: () => (existsSync(at("ssh-machines")) ? readFileSync(at("ssh-machines"), "utf8").trim().split("\n") : []),
    files: () => (existsSync(folder) ? readdirSync(folder).sort() : []),
    restore: (...args: Array<string>) =>
      new Promise<{ code: number; output: string }>((resolve) => {
        execFile(
          process.execPath,
          ["--import", "tsx", "scripts/backup.ts", "restore", ...args],
          { cwd: REPO, env: { ...process.env, ...env } },
          (error, stdout, stderr) => resolve({ code: error ? Number(error.code ?? -1) : 0, output: stdout + stderr })
        )
      }),
    remove: () => rmSync(root, { recursive: true, force: true }),
  }
}

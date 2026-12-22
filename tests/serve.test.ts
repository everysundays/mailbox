import { spawn } from "node:child_process"
import type { ChildProcess } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { readGmailConfig } from "@/gmail/config"
import { createGoogleOAuthClient } from "@/gmail/oauth"
import { isMailboxCaddy, otherEntries, portState } from "../scripts/serve-plan"
import type { ServeStatus } from "../scripts/serve-plan"

const REPO = path.resolve(import.meta.dirname, "..")
const HOST = "singkal.tail571ad9.ts.net"
const INSTALL = "serve --bg --yes --https=5443 http://127.0.0.1:3000"
const REMOVE = "serve --yes --https=5443 off"
const LINK = `https://${HOST}:5443/mailbox/`
const TEST_TIMEOUT_MS = 30_000

const others: ServeStatus = {
  TCP: { "443": { HTTPS: true }, "8443": { HTTPS: true } },
  Web: {
    [`${HOST}:443`]: { Handlers: { "/": { Proxy: "unix:/tmp/viewer.sock" } } },
    [`${HOST}:8443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:9120" } } },
  },
}

function served(host = HOST, proxy = "http://127.0.0.1:3000"): ServeStatus {
  return {
    TCP: { ...others.TCP, "5443": { HTTPS: true } },
    Web: {
      ...others.Web,
      [`${host}:5443`]: { Handlers: { "/": { Proxy: proxy } } },
    },
  }
}

const FAKE = `#!${process.execPath}
const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const name = path.basename(process.argv[1])
const args = process.argv.slice(2)
const line = args.join(" ")
const dir = process.env.FAKE_DIR
const file = (part) => path.join(dir, part)
const has = (part) => fs.existsSync(file(part))
const log = (text) => fs.appendFileSync(file("calls"), text + "\\n")
const out = (text) => process.stdout.write(text)
const pid = () => (has("caddy.pid") ? fs.readFileSync(file("caddy.pid"), "utf8") : "")
const alive = () => {
  try {
    return pid() !== "" && process.kill(Number(pid()), 0)
  } catch {
    return false
  }
}
const isServed = () => fs.readFileSync(file("status"), "utf8").includes("5443")
const programs = {
  tailscale() {
    if (line === "serve status --json") return out(fs.readFileSync(file("status"), "utf8"))
    if (args[0] === "status") return out(JSON.stringify({ Self: { DNSName: "${HOST}." } }))
    if (has("needs-root") && !process.env.AS_ROOT) {
      process.stderr.write("sending serve config: 401 Unauthorized: must be root, or be an operator")
      process.exit(1)
    }
    log("tailscale " + line)
    if (has("serve-fails")) process.exit(1)
    fs.copyFileSync(file(args.at(-1) === "off" ? "status-off" : "status-on"), file("status"))
  },
  sudo() {
    log("sudo")
    process.exit(spawnSync(args[0], args.slice(1), { stdio: "inherit", env: { ...process.env, AS_ROOT: "1" } }).status)
  },
  ps() {
    out("  564 /opt/caddy run --config /etc/Caddyfile --adapter caddyfile\\n")
    if (alive()) out(pid() + " " + fs.readFileSync(file("command"), "utf8") + "\\n")
  },
  lsof() {
    if (line.includes("-Fn")) return out("p1\\nn100.1.1.1:5443\\n" + (has("two-ports") ? "n127.0.0.1:8080\\n" : ""))
    if (has("stranger")) return out("p999\\n")
    if (!alive()) process.exit(1)
    out("p" + pid() + "\\n")
  },
  curl() {
    const local = line.includes("127.0.0.1:3000")
    const up = local ? !has("app-down") : alive() || (isServed() && !has("link-down"))
    if (!local) log("open " + args.at(-1))
    out(up ? "200" : "000")
  },
  caddy() {
    log("caddy " + line)
    fs.writeFileSync(file("caddy.pid"), String(process.pid))
    setInterval(() => {}, 1000)
  },
}
programs[name]()
`

let dir: string
let old: ChildProcess | undefined

function put(name: string, text = "") {
  writeFileSync(path.join(dir, name), text)
}

function calls() {
  const file = path.join(dir, "calls")
  const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : []
  return lines.filter((line, i) => line && line !== lines[i - 1])
}

function caddyfile() {
  return path.join(dir, ".kitchen", "mailbox-tls", "Caddyfile")
}

function caddyLine() {
  return `run --config ${caddyfile()} --adapter caddyfile`
}

function startOldCaddy() {
  old = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"])
  put("caddy.pid", String(old.pid))
}

function oldCaddyRuns() {
  return old?.exitCode === null && old.signalCode === null
}

async function serve(action: string) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", path.join(REPO, "scripts", "serve.ts"), action],
    {
      cwd: REPO,
      env: {
        HOME: dir,
        FAKE_DIR: dir,
        PATH: `${path.join(dir, "bin")}:/usr/bin:/bin`,
        MAILBOX_SERVE_WAIT_SECONDS: "1",
      },
    }
  )
  let output = ""
  child.stdout.on("data", (chunk) => (output += chunk))
  child.stderr.on("data", (chunk) => (output += chunk))
  const code = await new Promise((resolve) => child.on("close", resolve))
  return { code, output }
}

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "mailbox-serve-"))
  mkdirSync(path.join(dir, "bin"))
  mkdirSync(path.dirname(caddyfile()), { recursive: true })
  writeFileSync(caddyfile(), "")
  for (const name of ["tailscale", "sudo", "ps", "lsof", "curl", "caddy"]) {
    put(path.join("bin", name), FAKE)
    chmodSync(path.join(dir, "bin", name), 0o755)
  }
  put("status", JSON.stringify(others))
  put("status-off", JSON.stringify(others))
  put("status-on", JSON.stringify(served()))
  put("command", `/opt/homebrew/bin/caddy ${caddyLine()}`)
})

afterEach(() => {
  const file = path.join(dir, "caddy.pid")
  if (existsSync(file)) {
    try {
      process.kill(Number(readFileSync(file, "utf8")), "SIGKILL")
    } catch {
      old = undefined
    }
  }
  old = undefined
  rmSync(dir, { recursive: true, force: true })
})

describe("serve.ts", { timeout: TEST_TIMEOUT_MS }, () => {
  it("puts tailscale on 5443 first, then stops the mailbox caddy, then opens the link", async () => {
    startOldCaddy()
    const { code, output } = await serve("install")
    expect(output).toContain(`tailscale serve answers on ${LINK}`)
    expect(code).toBe(0)
    expect(oldCaddyRuns()).toBe(false)
    expect(calls()).toEqual([`tailscale ${INSTALL}`, `open ${LINK}`])
  })

  it("changes nothing the second time", async () => {
    await serve("install")
    rmSync(path.join(dir, "calls"))
    expect((await serve("install")).code).toBe(0)
    expect(calls()).toEqual([`open ${LINK}`])
  })

  it("uses sudo only when tailscale asks for root", async () => {
    put("needs-root")
    expect((await serve("install")).code).toBe(0)
    expect(calls()).toEqual(["sudo", `tailscale ${INSTALL}`, `open ${LINK}`])
  })

  it("leaves the caddy running when tailscale serve fails", async () => {
    startOldCaddy()
    put("serve-fails")
    expect((await serve("install")).code).not.toBe(0)
    expect(oldCaddyRuns()).toBe(true)
  })

  it("puts the caddy back when the link does not answer after the switch", async () => {
    startOldCaddy()
    put("link-down")
    const { code, output } = await serve("install")
    expect(code).not.toBe(0)
    expect(output).toContain(`mailbox caddy serves ${LINK} again`)
    expect(calls().filter((line) => !line.startsWith("open"))).toEqual([
      `tailscale ${INSTALL}`,
      `tailscale ${REMOVE}`,
      `caddy ${caddyLine()}`,
    ])
  })

  it("prints the commands to go back by hand when the caddy cannot start", async () => {
    startOldCaddy()
    put("link-down")
    rmSync(path.join(dir, "bin", "caddy"))
    const { code, output } = await serve("install")
    expect(code).not.toBe(0)
    expect(output).toContain(
      `sudo tailscale ${REMOVE}\nnohup caddy ${caddyLine()}`
    )
  })

  it.each([
    ["another program holds the port", "stranger"],
    ["the caddy also serves another port", "two-ports"],
    ["the app is down", "app-down"],
  ])("changes nothing when %s", async (_, flag) => {
    startOldCaddy()
    put(flag)
    const { code, output } = await serve("install")
    expect(code).not.toBe(0)
    expect(output).toContain("nothing was changed")
    expect(oldCaddyRuns()).toBe(true)
    expect(calls()).toEqual([])
  })

  it.each(["install", "uninstall", "restore"])(
    "%s leaves an entry on 5443 that is not the app alone",
    async (action) => {
      put("status", JSON.stringify(served(HOST, "http://127.0.0.1:9999")))
      const { code, output } = await serve(action)
      expect(code).not.toBe(0)
      expect(output).toContain("nothing was changed")
      expect(calls()).toEqual([])
    }
  )

  it("stops before the caddy when an entry on another port changed", async () => {
    startOldCaddy()
    const { TCP, Web } = served()
    put(
      "status-on",
      JSON.stringify({ TCP, Web: { ...Web, [`${HOST}:443`]: {} } })
    )
    const { code, output } = await serve("install")
    expect(code).not.toBe(0)
    expect(output).toContain("other ports changed")
    expect(oldCaddyRuns()).toBe(true)
  })

  it("removes only 5443 and does nothing when it is already gone", async () => {
    put("status", JSON.stringify(served()))
    expect((await serve("uninstall")).code).toBe(0)
    expect((await serve("uninstall")).code).toBe(0)
    expect(calls()).toEqual([`tailscale ${REMOVE}`])
  })

  it("goes back to the caddy with one command", async () => {
    put("status", JSON.stringify(served()))
    expect((await serve("restore")).code).toBe(0)
    expect(calls().slice(0, 2)).toEqual([
      `tailscale ${REMOVE}`,
      `caddy ${caddyLine()}`,
    ])
  })
})

describe("serve status", () => {
  it("knows the app, a free port and any other entry", () => {
    expect(portState(others, HOST)).toBe("free")
    expect(portState(served(), HOST)).toBe("app")
    expect(portState(served("macmini.tail571ad9.ts.net"), HOST)).toBe("other")
    expect(
      portState({ ...served(), AllowFunnel: { [`${HOST}:5443`]: true } }, HOST)
    ).toBe("other")
  })

  it("compares everything except 5443", () => {
    expect(otherEntries(served())).toBe(otherEntries(others))
    expect(
      otherEntries({ ...others, AllowFunnel: { [`${HOST}:443`]: true } })
    ).not.toBe(otherEntries(others))
  })
})

describe("gmail sign-in", () => {
  it("comes back to the configured address whatever proxy is in front", () => {
    const redirectUri = `${LINK}api/accounts/callback`
    const oauth = createGoogleOAuthClient(
      readGmailConfig({
        GOOGLE_CLIENT_ID: "id",
        GOOGLE_CLIENT_SECRET: "secret",
        GOOGLE_REDIRECT_URI: redirectUri,
      })
    )
    const { searchParams } = new URL(oauth.authUrl("state"))
    expect(searchParams.get("redirect_uri")).toBe(redirectUri)
  })
})

describe("mailbox caddy", () => {
  it.each([
    ["/opt/caddy run --config /h/.kitchen/mailbox-tls/Caddyfile", true],
    ["/opt/caddy run --config /etc/Caddyfile", false],
    ["/opt/caddy run", false],
    ["/opt/caddy run --config /x/.kitchen/mailbox-tls/Caddyfile", false],
    ["node caddy run --config /h/.kitchen/mailbox-tls/Caddyfile", false],
  ])("%s: %s", (command, expected) => {
    expect(isMailboxCaddy(command, "/h")).toBe(expected)
  })
})

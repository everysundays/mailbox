import { describe, expect, it } from "vitest"
import {
  installArgs,
  isMailboxCaddy,
  otherPorts,
  parsePid,
  portsIn,
  servesApp,
  servesNothing,
  uninstallArgs,
} from "../scripts/serve-plan"
import type { ServeStatus } from "../scripts/serve-plan"

const HOST = "singkal.tail571ad9.ts.net"

const viewer: ServeStatus = {
  TCP: { "443": { HTTPS: true }, "8443": { HTTPS: true } },
  Web: {
    [`${HOST}:443`]: {
      Handlers: { "/": { Proxy: "unix:/Users/lh/.tk/viewer.sock" } },
    },
    [`${HOST}:8443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:9120" } } },
  },
}

const withApp: ServeStatus = {
  TCP: { ...viewer.TCP, "5443": { HTTPS: true } },
  Web: {
    ...viewer.Web,
    [`${HOST}:5443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } },
  },
}

describe("serve args", () => {
  it("installs on 5443 in the background at the root of the app", () => {
    expect(installArgs()).toEqual([
      "serve",
      "--bg",
      "--yes",
      "--https=5443",
      "http://127.0.0.1:3000",
    ])
  })

  it("removes only 5443", () => {
    expect(uninstallArgs()).toEqual(["serve", "--yes", "--https=5443", "off"])
  })

  it("never targets 443", () => {
    for (const args of [installArgs(), uninstallArgs()]) {
      expect(portsIn(args)).toEqual([5443])
      expect(args.some((arg) => /(^|\D)443(\D|$)/.test(arg))).toBe(false)
      expect(args).not.toContain("reset")
    }
  })
})

describe("serve status", () => {
  it("sees the app on 5443", () => {
    expect(servesApp(withApp)).toBe(true)
    expect(servesApp(viewer)).toBe(false)
  })

  it("sees 5443 gone", () => {
    expect(servesNothing(viewer)).toBe(true)
    expect(servesNothing(withApp)).toBe(false)
  })

  it("keeps the other ports equal when only 5443 changes", () => {
    expect(otherPorts(withApp)).toBe(otherPorts(viewer))
  })

  it("notices a change on 443", () => {
    const changed: ServeStatus = {
      ...withApp,
      Web: { ...withApp.Web, [`${HOST}:443`]: { Handlers: {} } },
    }
    expect(otherPorts(changed)).not.toBe(otherPorts(viewer))
  })
})

describe("caddy", () => {
  it("stops only the mailbox caddy", () => {
    expect(
      isMailboxCaddy(
        "/opt/homebrew/opt/caddy/bin/caddy run --config /Users/lh/.kitchen/mailbox-tls/Caddyfile --adapter caddyfile"
      )
    ).toBe(true)
    expect(
      isMailboxCaddy(
        "/opt/homebrew/opt/caddy/bin/caddy run --config /etc/Caddyfile"
      )
    ).toBe(false)
    expect(isMailboxCaddy("node server/start.ts mailbox-tls/Caddyfile")).toBe(
      false
    )
  })

  it("reads a pid file", () => {
    expect(parsePid("16366\n")).toBe(16366)
    expect(parsePid("")).toBeUndefined()
    expect(parsePid("1")).toBeUndefined()
  })
})

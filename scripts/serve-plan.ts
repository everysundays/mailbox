import path from "node:path"

export const SERVE_PORT = 5443
export const APP_ORIGIN = "http://127.0.0.1:3000"
const CADDY_CONFIG = path.join(".kitchen", "mailbox-tls", "Caddyfile")
const NEEDS_ROOT = /must be root|access denied/i

interface WebEntry {
  Handlers?: Record<string, { Proxy?: string }>
}

export interface ServeStatus {
  TCP?: Record<string, { HTTPS?: boolean }>
  Web?: Record<string, WebEntry>
  AllowFunnel?: Record<string, boolean>
}

export type PortState = "free" | "app" | "other"

export function installArgs() {
  return ["serve", "--bg", "--yes", `--https=${SERVE_PORT}`, APP_ORIGIN]
}

export function uninstallArgs() {
  return ["serve", "--yes", `--https=${SERVE_PORT}`, "off"]
}

function isServePort(key: string) {
  return key.split(":").at(-1) === String(SERVE_PORT)
}

function ownEntries<T>(entries: Record<string, T> | undefined) {
  return Object.entries(entries ?? {}).filter(([key]) => isServePort(key))
}

export function portState(status: ServeStatus, host: string): PortState {
  const tcp = ownEntries(status.TCP)
  const web = ownEntries(status.Web)
  const funnel = ownEntries(status.AllowFunnel)
  if (tcp.length + web.length + funnel.length === 0) return "free"
  const handlers = Object.entries(web[0]?.[1].Handlers ?? {})
  const isApp =
    tcp.length === 1 &&
    tcp[0][1].HTTPS === true &&
    web.length === 1 &&
    web[0][0] === `${host}:${SERVE_PORT}` &&
    handlers.length === 1 &&
    handlers[0][0] === "/" &&
    handlers[0][1].Proxy === APP_ORIGIN &&
    !funnel.some(([, open]) => open)
  return isApp ? "app" : "other"
}

function withoutOwnEntries(value: unknown) {
  if (!value || typeof value !== "object") return value
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !isServePort(key))
  )
}

export function otherEntries(status: ServeStatus) {
  const sections = Object.entries(status)
    .map(([name, value]) => [name, withoutOwnEntries(value)] as const)
    .filter(([, value]) => value && Object.keys(value).length > 0)
  return JSON.stringify(Object.fromEntries(sections))
}

export function needsRoot(message: string) {
  return NEEDS_ROOT.test(message)
}

export function caddyConfig(home: string) {
  return path.join(home, CADDY_CONFIG)
}

export function caddyArgs(action: "run" | "validate", home: string) {
  return [action, "--config", caddyConfig(home), "--adapter", "caddyfile"]
}

export function certificateFile(caddyfile: string) {
  return /^\s*tls\s+(\S+)\s+\S+\s*$/m.exec(caddyfile)?.[1]
}

export function isMailboxCaddy(command: string, home: string) {
  const [program, ...args] = command.trim().split(/\s+/)
  return (
    path.basename(program) === "caddy" &&
    args[0] === "run" &&
    args[args.indexOf("--config") + 1] === caddyConfig(home)
  )
}

export function mailboxCaddyPids(processes: string, home: string) {
  return processes.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(.+)$/.exec(line)
    return match && isMailboxCaddy(match[2], home) ? [Number(match[1])] : []
  })
}

export function lsofField(output: string, field: "p" | "n") {
  return output
    .split("\n")
    .filter((line) => line.startsWith(field))
    .map((line) => line.slice(1))
}

export function listensElsewhere(names: Array<string>) {
  return names.some((name) => !isServePort(name))
}

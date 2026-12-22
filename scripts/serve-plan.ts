export const SERVE_PORT = 5443
export const APP_TARGET = "http://127.0.0.1:3000"
export const PROTECTED_PORTS = [443]

const CADDY_CONFIG = "mailbox-tls/Caddyfile"

export type ServeStatus = {
  TCP?: Record<string, Record<string, unknown>>
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>
}

const PORT_FLAG = /^--(?:https|http|tcp|tls-terminated-tcp)=(\d+)$/

export function portsIn(args: Array<string>) {
  return args.flatMap((arg) => {
    const match = PORT_FLAG.exec(arg)
    return match ? [Number(match[1])] : []
  })
}

function assertSafePort(args: Array<string>) {
  const ports = portsIn(args)
  if (
    ports.length !== 1 ||
    ports[0] !== SERVE_PORT ||
    PROTECTED_PORTS.includes(ports[0])
  )
    throw new Error(
      `serve args must target only port ${SERVE_PORT}: ${args.join(" ")}`
    )
  return args
}

export function installArgs() {
  return assertSafePort([
    "serve",
    "--bg",
    "--yes",
    `--https=${SERVE_PORT}`,
    APP_TARGET,
  ])
}

export function uninstallArgs() {
  return assertSafePort(["serve", "--yes", `--https=${SERVE_PORT}`, "off"])
}

export function statusArgs() {
  return ["serve", "status", "--json"]
}

function isServePort(key: string) {
  return key === String(SERVE_PORT) || key.endsWith(`:${SERVE_PORT}`)
}

function withoutServePort<T>(entries: Record<string, T> | undefined) {
  return Object.fromEntries(
    Object.entries(entries ?? {}).filter(([key]) => !isServePort(key))
  )
}

export function otherPorts(status: ServeStatus) {
  return JSON.stringify({
    TCP: withoutServePort(status.TCP),
    Web: withoutServePort(status.Web),
  })
}

export function servesApp(status: ServeStatus) {
  const https = status.TCP?.[String(SERVE_PORT)]?.HTTPS === true
  const web = Object.entries(status.Web ?? {}).find(([key]) => isServePort(key))
  return https && web?.[1].Handlers?.["/"]?.Proxy === APP_TARGET
}

export function servesNothing(status: ServeStatus) {
  return (
    !status.TCP?.[String(SERVE_PORT)] &&
    !Object.keys(status.Web ?? {}).some(isServePort)
  )
}

export function isMailboxCaddy(command: string) {
  return /(^|\/)caddy\s/.test(command) && command.includes(CADDY_CONFIG)
}

export function parsePid(text: string) {
  const pid = Number(text.trim())
  return Number.isInteger(pid) && pid > 1 ? pid : undefined
}

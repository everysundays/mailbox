import { readFileSync } from "node:fs"
import path from "node:path"
import { BASE_PATH } from "@/base-path"
import { REPO } from "../web/served-files"

const SERVER_ENTRY = path.join(REPO, "dist", "server", "server.js")
const WIRE_STRING = 1
const WIRE_ARRAY = 9
const WIRE_OBJECT = 10
const WIRE_FEATURES = 127
const WIRE_ERROR = "$TSR/Error"

type Sent = string | Array<Sent> | { [name: string]: Sent }

function functionId(name: string) {
  const entry = readFileSync(SERVER_ENTRY, "utf8")
  const [, id] = new RegExp(`"([0-9a-f]+)": \\{\\s*functionName: "${name}_`).exec(entry) ?? []
  if (!id) throw new Error(`the built app has no server function ${name}`)
  return id
}

function wireFormat(payload: Sent) {
  let nextIndex = 0
  const node = (value: Sent): object => {
    if (typeof value === "string") return { t: WIRE_STRING, s: value }
    const i = nextIndex++
    if (Array.isArray(value)) return { t: WIRE_ARRAY, i, a: value.map(node), o: 0 }
    return { t: WIRE_OBJECT, i, p: { k: Object.keys(value), v: Object.values(value).map(node) }, o: 0 }
  }
  return JSON.stringify({ t: node(payload), f: WIRE_FEATURES, m: [] })
}

export async function callApp(port: number, name: string, data: Sent) {
  const origin = `http://127.0.0.1:${port}`
  const reply = await fetch(`${origin}${BASE_PATH}/_serverFn/${functionId(name)}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-tsr-serverFn": "true", origin },
    body: wireFormat({ data }),
  })
  const answer = await reply.text()
  if (!reply.ok || answer.includes(WIRE_ERROR)) throw new Error(`the app refused ${name}: ${reply.status} ${answer}`)
}

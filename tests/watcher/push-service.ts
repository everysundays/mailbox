import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import https from "node:https"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"

export interface ReceivedPush {
  authorization: string
  body: Buffer
}

function certificate(folder: string) {
  const [key, cert] = ["key.pem", "cert.pem"].map((name) => path.join(folder, name))
  const names = ["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"]
  const files = ["-keyout", key, "-out", cert]
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", ...names, ...files], {
    stdio: "ignore",
  })
  return { key, cert }
}

export async function startPushService() {
  const folder = mkdtempSync(path.join(os.tmpdir(), "mailbox-push-"))
  const { key, cert } = certificate(folder)
  const received: Array<ReceivedPush> = []
  const statuses: Array<number> = []
  const server = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (request, response) => {
    const chunks: Array<Buffer> = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => {
      received.push({ authorization: request.headers.authorization ?? "", body: Buffer.concat(chunks) })
      response.writeHead(statuses.shift() ?? 201)
      response.end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve))
  return {
    received,
    answerOnce: (...once: Array<number>) => statuses.push(...once),
    endpoint: `https://localhost:${(server.address() as AddressInfo).port}/secret-phone`,
    trust: { NODE_EXTRA_CA_CERTS: cert },
    stop: () => {
      server.close()
      rmSync(folder, { recursive: true, force: true })
    },
  }
}

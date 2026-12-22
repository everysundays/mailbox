import { execFile } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"

const FOLDER = '"$HOME/.local/share/mailbox-backup"'
const ANY_COPY = `mailbox-${["9999", "99", "99"].join("-").replaceAll("9", "[0-9]")}.sqlite`
const NIGHT = /^\d{4}-\d{2}-\d{2}$/
const COPIES_KEPT = 14
const LEFT_OVER_AFTER_MINUTES = 60
const LONGEST_COPY_MS = 10 * 60_000
const NEWLINE = 10
const SSH_OPTIONS = [
  "BatchMode=yes",
  "ConnectTimeout=10",
  "ServerAliveInterval=5",
  "ServerAliveCountMax=3",
].flatMap((option) => ["-o", option])

function reasonOf(error: Error & { killed?: boolean }, stderr: Buffer) {
  if (error.killed) return "took too long"
  return stderr.toString("utf8").trim().split("\n").at(-1) || "ssh failed"
}

function onMachine(machine: string, lines: Array<string>, input?: Buffer) {
  const command = `sh -c '${["set -e", "umask 077", ...lines].join("\n")}'`
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      "ssh",
      [...SSH_OPTIONS, machine, command],
      { encoding: "buffer", maxBuffer: Infinity, timeout: LONGEST_COPY_MS },
      (error, stdout, stderr) => {
        if (error) reject(new Error(`${machine}: ${reasonOf(error, stderr)}`))
        else resolve(stdout)
      }
    )
    child.stdin?.on("error", () => undefined)
    child.stdin?.end(input)
  })
}

function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex")
}

function sha256On(file: string) {
  return `$(shasum -a 256 < ${file} | cut -c1-64)`
}

function copyOf(night: string) {
  if (!NIGHT.test(night)) throw new Error(`not a date like 2026-01-31: ${night}`)
  return `mailbox-${night}.sqlite`
}

export async function hasCopy(machine: string, night: string) {
  const answer = await onMachine(machine, [
    `if [ -f ${FOLDER}/${copyOf(night)} ]; then echo yes; fi`,
  ])
  return answer.toString("utf8").trim() === "yes"
}

export async function sendCopy(machine: string, night: string, bytes: Buffer) {
  const incoming = `incoming-${randomUUID()}.part`
  const copy = copyOf(night)
  const kept = await onMachine(
    machine,
    [
      `mkdir -p ${FOLDER}`,
      `chmod 700 ${FOLDER}`,
      `cd ${FOLDER}`,
      `find . -maxdepth 1 -type f -name "incoming-*.part" -mmin +${LEFT_OVER_AFTER_MINUTES} -delete`,
      `cat > ${incoming}`,
      `if [ "${sha256On(incoming)}" != ${sha256(bytes)} ]; then`,
      `rm -f ${incoming}; echo "the copy was cut off" >&2; exit 1`,
      "fi",
      `mv ${incoming} ${copy}`,
      `ls -d ${ANY_COPY} | sort -r | tail -n +${COPIES_KEPT + 1} |`,
      `while read -r old; do [ "$old" = ${copy} ] || rm -f "$old"; done || true`,
      `ls -d ${ANY_COPY} | wc -l`,
    ],
    bytes
  )
  return Number(kept.toString("utf8"))
}

export async function fetchCopy(machine: string, night?: string) {
  const answer = await onMachine(machine, [
    `cd ${FOLDER}`,
    `copy=$(ls -d ${night ? copyOf(night) : ANY_COPY} | sort | tail -n 1)`,
    '[ -n "$copy" ]',
    `echo "$copy ${sha256On('"$copy"')}"`,
    'cat "$copy"',
  ])
  const headerEnd = answer.indexOf(NEWLINE)
  const [name, hash] = answer.toString("utf8", 0, headerEnd).split(" ")
  const bytes = answer.subarray(headerEnd + 1)
  if (sha256(bytes) !== hash) throw new Error(`${machine}: the copy was cut off`)
  return { name, bytes }
}

import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { KILLED, PRIVATE_FILES, SECRET, makeMachine } from "./fake-machine"
import type { Outcome } from "./fake-machine"

const TIMEOUT_MS = 40_000
const ALWAYS = "100000"
const WITH_ADDED_FILE = { added: "only in the release" }
const READ_ONLY = 0o555
const WRITABLE = 0o755

let machine: Awaited<ReturnType<typeof makeMachine>>

beforeEach(async () => {
  machine = await makeMachine()
}, TIMEOUT_MS)

afterEach(() => machine.remove())

function expectPrivateFilesUntouched({ output }: Outcome) {
  PRIVATE_FILES.forEach((name) => expect(machine.liveFile(name)).toBe(`${SECRET} ${name}`))
  expect(output).not.toContain(SECRET)
}

async function expectOldVersionRuns(outcome: Outcome) {
  expectPrivateFilesUntouched(outcome)
  expect(machine.git(machine.live, "rev-parse", "HEAD")).toBe(machine.first)
  expect(machine.git(machine.live, "status", "--porcelain")).toBe("")
  expect(machine.liveFile("node_modules/version")).toBe("old")
  expect(machine.liveFile("dist/version")).toBe("old")
  expect(await machine.runningCommit()).toBe(machine.first)
}

test("a release builds beside the running app, swaps only when both jobs are gone, and starts the worker last", async () => {
  const commit = machine.publish("new")
  const outcome = await machine.deploy()
  expect(outcome.output).toContain(`${commit} is running`)
  expect(outcome.code).toBe(0)
  expect(machine.log()).toEqual([
    "ci --include=dev | files old+old | running sync+web",
    "run build | files old+old | running sync+web",
    "stop sync | files old+old | running sync+web",
    "gone sync | files old+old | running web",
    "stop web | files old+old | running web",
    "gone web | files old+old | running nothing",
    "start web | files new+new | running web",
    "start sync | files new+new | running sync+web",
  ])
  expect(await machine.runningCommit()).toBe(commit)
  expect(machine.git(machine.live, "rev-parse", "HEAD")).toBe(commit)
  expect(machine.leftovers()).toEqual([])
  expectPrivateFilesUntouched(outcome)
}, TIMEOUT_MS)

test("a refused start is tried again", async () => {
  const commit = machine.publish("new")
  machine.set("refuse-web", "1")
  expect((await machine.deploy()).code).toBe(0)
  expect(machine.log().filter((line) => line.startsWith("refused web"))).toHaveLength(1)
  expect(await machine.runningCommit()).toBe(commit)
}, TIMEOUT_MS)

test.each(["ci", "run build"])("a failed npm %s leaves the old version running without a stop", async (step) => {
  machine.publish("new")
  machine.set("npm-fails", step)
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(1)
  expect(machine.log().filter((line) => /^(stop|start)/.test(line))).toEqual([])
  expect(machine.leftovers()).toEqual([])
  await expectOldVersionRuns(outcome)
}, TIMEOUT_MS)

test("a new version that does not answer is replaced by the previous one, worker last", async () => {
  machine.publish("broken")
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(1)
  expect(outcome.output).toContain(`${machine.first} is running again`)
  expect(machine.log().filter((line) => line.startsWith("start"))).toEqual([
    "start web | files broken+broken | running web",
    "start web | files old+old | running web",
    "start sync | files old+old | running sync+web",
  ])
  expect(machine.leftovers()).toEqual([])
  await expectOldVersionRuns(outcome)
}, TIMEOUT_MS)

test("when the previous version cannot start either, the exit code differs", async () => {
  machine.publish("new")
  machine.set("refuse-web", ALWAYS)
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(2)
  expect(outcome.output).toContain("is not fully running again")
  expect(machine.liveFile("dist/version")).toBe("old")
  expectPrivateFilesUntouched(outcome)
}, TIMEOUT_MS)

test.each(["data/one.sqlite", "accounts/new.json", ".env.production"])(
  "a release that carries %s is refused before anything runs",
  async (name) => {
    machine.publish("new", { [name]: "from the release" })
    const outcome = await machine.deploy()
    expect(outcome.code).toBe(1)
    expect(machine.log()).toEqual([])
    await expectOldVersionRuns(outcome)
  },
  TIMEOUT_MS
)

test("a merge that dies halfway leaves the old files, not a mix", async () => {
  machine.publish("new", WITH_ADDED_FILE)
  machine.set("merge", "dies")
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(1)
  expect(machine.liveFile("version")).toBe("old")
  expect(existsSync(path.join(machine.live, "added"))).toBe(false)
  await expectOldVersionRuns(outcome)
  machine.clear("merge")
  expect((await machine.deploy()).code).toBe(0)
}, TIMEOUT_MS)

test("old files that cannot be put back start nothing and exit 2, and the next deploy puts them back", async () => {
  const commit = machine.publish("new", WITH_ADDED_FILE)
  machine.set("merge", "dies")
  machine.set("restore", "fails")
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(2)
  expect(outcome.output).not.toContain("is running again")
  expect(machine.log().filter((line) => line.startsWith("start"))).toEqual([])
  expectPrivateFilesUntouched(outcome)
  machine.clear("merge")
  machine.clear("restore")
  expect((await machine.deploy()).code).toBe(0)
  expect(await machine.runningCommit()).toBe(commit)
}, TIMEOUT_MS)

test("Ctrl-C during the merge does not reach git", async () => {
  const commit = machine.publish("new")
  machine.set("merge", "slow")
  expect(await machine.deployThenCtrlC()).toBe(0)
  expect(await machine.runningCommit()).toBe(commit)
}, TIMEOUT_MS)

test("a worker that does not stay up is not a release", async () => {
  machine.publish("new", { worker: "crashes" })
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(1)
  expect(outcome.output).toContain("does not stay up")
  await expectOldVersionRuns(outcome)
}, TIMEOUT_MS)

test("a deploy killed in the swap is put back by the next one before it builds", async () => {
  machine.publish("new", WITH_ADDED_FILE)
  machine.set("merge", "kills-deploy")
  expect((await machine.deploy()).code).toBe(KILLED)
  machine.clear("merge")
  machine.set("npm-fails", "ci")
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(1)
  expect(machine.leftovers()).toEqual([])
  await expectOldVersionRuns(outcome)
}, TIMEOUT_MS)

test("a new version that runs counts as released when only the clean-up fails", async () => {
  const commit = machine.publish("new")
  const locked = path.join(machine.live, "node_modules", "locked")
  mkdirSync(locked)
  writeFileSync(path.join(locked, "file"), "")
  chmodSync(locked, READ_ONLY)
  const outcome = await machine.deploy()
  chmodSync(path.join(`${machine.live}.release`, "previous", "node_modules", "locked"), WRITABLE)
  expect(outcome.output).toContain("cannot clean up")
  expect(outcome.output).toContain(`${commit} is running`)
  expect(outcome.code).toBe(0)
  expect(await machine.runningCommit()).toBe(commit)
}, TIMEOUT_MS)

test("a wrong port is noticed before anything is built or stopped", async () => {
  machine.publish("new")
  const outcome = await machine.deploy({ PORT: "1" })
  expect(outcome.code).toBe(1)
  expect(outcome.output).toContain("set PORT")
  expect(machine.log()).toEqual([])
  await expectOldVersionRuns(outcome)
}, TIMEOUT_MS)

const UNSAFE_FOLDERS: Array<[string, () => void]> = [
  ["is dirty", () => writeFileSync(path.join(machine.live, "version"), "edited")],
  ["is on another branch", () => machine.git(machine.live, "switch", "-q", "-c", "other")],
  ["has its own commit", () => machine.git(machine.live, "commit", "-q", "--allow-empty", "-m", "own")],
]

test.each(UNSAFE_FOLDERS)("a folder that %s stops the release before anything runs", async (_, spoil) => {
  machine.publish("new")
  spoil()
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(1)
  expect(machine.log()).toEqual([])
  expect(await machine.runningCommit()).toBe(machine.first)
  expectPrivateFilesUntouched(outcome)
}, TIMEOUT_MS)

test("a second deploy does not start while one is running", async () => {
  machine.publish("new")
  const outcomes = await Promise.all([machine.deploy(), machine.deploy()])
  expect(outcomes.map(({ code }) => code).sort()).toEqual([0, 1])
  expect(machine.log().filter((line) => line.startsWith("ci"))).toHaveLength(1)
}, TIMEOUT_MS)

test("installing a running service waits until the old process is gone", async () => {
  const outcome = await machine.installService("web")
  expect(outcome.output).toContain("installed co.everysundays.mailbox.web")
  expect(outcome.code).toBe(0)
  expect(machine.log().map((line) => line.split(" | ")[0])).toEqual(["stop web", "gone web", "start web"])
}, TIMEOUT_MS)

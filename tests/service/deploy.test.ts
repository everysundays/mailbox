import { writeFileSync } from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { PRIVATE_FILES, SECRET, makeMachine } from "./fake-machine"
import type { Outcome } from "./fake-machine"

const TIMEOUT_MS = 40_000
const ALWAYS = "100000"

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
  expect(outcome.output).toContain("did not come back whole")
  expect(machine.liveFile("dist/version")).toBe("old")
  expectPrivateFilesUntouched(outcome)
}, TIMEOUT_MS)

test("a release that carries a file over private data is put back", async () => {
  machine.publish("new", { "data/one.sqlite": "from the release" })
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(1)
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

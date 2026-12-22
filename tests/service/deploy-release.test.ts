import { chmodSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { expect, test } from "vitest"
import { TIMEOUT_MS, expectPrivateFilesUntouched, machine } from "./deploy-machine"

const READ_ONLY = 0o555
const WRITABLE = 0o755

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

test("Ctrl-C during the merge does not reach git", async () => {
  const commit = machine.publish("new")
  machine.set("merge", "slow")
  expect(await machine.deployThenCtrlC()).toBe(0)
  expect(await machine.runningCommit()).toBe(commit)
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

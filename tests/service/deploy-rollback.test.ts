import { expect, test } from "vitest"
import { TIMEOUT_MS, expectOldVersionRuns, expectPrivateFilesUntouched, machine } from "./deploy-machine"

const ALWAYS = "100000"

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

test("a worker that does not stay up is not a release", async () => {
  machine.publish("new", { worker: "crashes" })
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(1)
  expect(outcome.output).toContain("does not stay up")
  await expectOldVersionRuns(outcome)
}, TIMEOUT_MS)

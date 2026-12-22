import { writeFileSync } from "node:fs"
import path from "node:path"
import { expect, test } from "vitest"
import { TIMEOUT_MS, expectOldVersionRuns, expectPrivateFilesUntouched, machine } from "./deploy-machine"

test.each(["ci", "run build"])("a failed npm %s leaves the old version running without a stop", async (step) => {
  machine.publish("new")
  machine.set("npm-fails", step)
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(1)
  expect(machine.log().filter((line) => /^(stop|start)/.test(line))).toEqual([])
  expect(machine.leftovers()).toEqual([])
  await expectOldVersionRuns(outcome)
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

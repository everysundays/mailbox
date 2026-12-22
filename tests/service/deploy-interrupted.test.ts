import { existsSync, rmSync } from "node:fs"
import path from "node:path"
import { expect, test } from "vitest"
import { TIMEOUT_MS, WITH_ADDED_FILE, expectOldVersionRuns, expectPrivateFilesUntouched, machine } from "./deploy-machine"
import { KILLED } from "./fake-machine"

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

test("a deploy killed in the swap is not put back over a commit made since", async () => {
  machine.publish("new", WITH_ADDED_FILE)
  machine.set("merge", "kills-deploy")
  await machine.deploy()
  machine.clear("merge")
  rmSync(path.join(machine.live, ".git", "index.lock"))
  machine.git(machine.live, "commit", "-q", "--allow-empty", "-m", "own")
  const own = machine.git(machine.live, "rev-parse", "HEAD")
  const outcome = await machine.deploy()
  expect(outcome.code).toBe(2)
  expect(outcome.output).toContain("after the cut-off")
  expect(machine.git(machine.live, "rev-parse", "HEAD")).toBe(own)
}, TIMEOUT_MS)

import { afterEach, beforeEach, expect } from "vitest"
import { PRIVATE_FILES, SECRET, makeMachine } from "./fake-machine"
import type { Outcome } from "./fake-machine"

export const TIMEOUT_MS = 40_000
export const WITH_ADDED_FILE = { added: "only in the release" }

export let machine: Awaited<ReturnType<typeof makeMachine>>

beforeEach(async () => {
  machine = await makeMachine()
}, TIMEOUT_MS)

afterEach(() => machine.remove())

export function expectPrivateFilesUntouched({ output }: Outcome) {
  PRIVATE_FILES.forEach((name) => expect(machine.liveFile(name)).toBe(`${SECRET} ${name}`))
  expect(output).not.toContain(SECRET)
}

export async function expectOldVersionRuns(outcome: Outcome) {
  expectPrivateFilesUntouched(outcome)
  expect(machine.git(machine.live, "rev-parse", "HEAD")).toBe(machine.first)
  expect(machine.git(machine.live, "status", "--porcelain")).toBe("")
  expect(machine.liveFile("node_modules/version")).toBe("old")
  expect(machine.liveFile("dist/version")).toBe("old")
  expect(await machine.runningCommit()).toBe(machine.first)
}

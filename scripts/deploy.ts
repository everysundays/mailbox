import { execFileSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { BASE_PATH } from "../src/base-path.ts"
import { causeChain } from "../src/gmail/errors.ts"
import {
  PAUSE_MS,
  SYNC_LABEL,
  WAIT_MS,
  WEB_LABEL,
  isLoaded,
  plistFile,
  startJob,
  stopJob,
} from "./launchd.ts"

const LIVE = path.resolve(
  process.argv[2] ?? path.join(import.meta.dirname, "..")
)
const RELEASE_DIR = `${LIVE}.release`
const NEXT = path.join(RELEASE_DIR, "next")
const PREVIOUS = path.join(RELEASE_DIR, "previous")
const LOCK = path.join(RELEASE_DIR, "deploy.pid")
const BUILT_FOLDERS = ["node_modules", "dist"]
const BRANCH = "main"
const PORT = process.env.PORT || "3000"
const APP_URL = `http://127.0.0.1:${PORT}${BASE_PATH}`
const ANSWER_TIMEOUT_MS = 5000
const HTTP_OK = 200
const NO_SUCH_PROCESS = "ESRCH"
const PROBE_SIGNAL = 0
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const
const PREVIOUS_RUNS_EXIT_CODE = 1
const BROKEN_EXIT_CODE = 2

type Step = () => unknown

function git(...args: Array<string>) {
  return execFileSync("git", args, {
    cwd: LIVE,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim()
}

function npm(...args: Array<string>) {
  execFileSync("npm", args, { cwd: NEXT, stdio: "inherit" })
}

function isAlive(pid: number) {
  try {
    process.kill(pid, PROBE_SIGNAL)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== NO_SUCH_PROCESS
  }
}

function takeLock() {
  mkdirSync(RELEASE_DIR, { recursive: true })
  if (existsSync(LOCK)) {
    const owner = Number(readFileSync(LOCK, "utf8"))
    if (owner > 0 && isAlive(owner))
      throw new Error(`another deploy is running (pid ${owner})`)
    rmSync(LOCK)
  }
  writeFileSync(LOCK, String(process.pid), { flag: "wx" })
}

function assertCleanMain() {
  const branch = git("branch", "--show-current")
  if (branch !== BRANCH)
    throw new Error(`${LIVE} is on "${branch}", not on ${BRANCH}`)
  const changes = git("status", "--porcelain")
  if (changes)
    throw new Error(`${LIVE} has changes that are not committed:\n${changes}`)
}

function assertInstalled(label: string) {
  if (!existsSync(plistFile(label)))
    throw new Error(`${label} is not installed: ${plistFile(label)} is missing`)
  isLoaded(label)
}

function fetchNewest() {
  git("fetch", "origin", BRANCH)
  const commit = git("rev-parse", "FETCH_HEAD")
  try {
    git("merge-base", "--is-ancestor", "HEAD", commit)
  } catch (cause) {
    throw new Error(`${LIVE} cannot fast-forward to ${commit}`, { cause })
  }
  return commit
}

function removeNext() {
  rmSync(NEXT, { recursive: true, force: true })
  git("worktree", "prune")
}

function buildNext(commit: string) {
  removeNext()
  git("worktree", "add", "--detach", NEXT, commit)
  npm("ci", "--include=dev")
  npm("run", "build")
}

function moveFolder(name: string, from: string, to: string) {
  if (!existsSync(path.join(from, name))) return
  renameSync(path.join(from, name), path.join(to, name))
}

function swapIn(commit: string) {
  BUILT_FOLDERS.forEach((name) => {
    moveFolder(name, LIVE, PREVIOUS)
    moveFolder(name, NEXT, LIVE)
  })
  git("merge", "--ff-only", "--no-overwrite-ignore", commit)
}

function swapBack() {
  BUILT_FOLDERS.filter((name) => existsSync(path.join(PREVIOUS, name))).forEach(
    (name) => {
      moveFolder(name, LIVE, NEXT)
      moveFolder(name, PREVIOUS, LIVE)
    }
  )
}

function ask(address: string) {
  return fetch(`${APP_URL}${address}`, {
    signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
  })
}

async function assertRunning(commit: string) {
  const report = (await (await ask("/api/health")).json()) as {
    commit?: string
  }
  if (report.commit !== commit)
    throw new Error(`the page runs ${report.commit}, not ${commit}`)
}

async function assertPage() {
  const { status } = await ask("/")
  if (status !== HTTP_OK) throw new Error(`the page answered ${status}`)
}

async function waitFor(check: () => Promise<void>) {
  const deadline = Date.now() + WAIT_MS
  for (;;) {
    try {
      return await check()
    } catch (cause) {
      if (Date.now() > deadline)
        throw new Error(`no good answer within ${WAIT_MS} ms`, { cause })
      await sleep(PAUSE_MS)
    }
  }
}

async function putBack(commit: string) {
  const steps: Array<Step> = [
    () => stopJob(SYNC_LABEL),
    () => stopJob(WEB_LABEL),
    swapBack,
    () => git("reset", "--keep", commit),
    () => startJob(WEB_LABEL),
    () => waitFor(assertPage),
    () => startJob(SYNC_LABEL),
  ]
  let failed = false
  for (const step of steps) {
    try {
      await step()
    } catch (error) {
      failed = true
      console.error(`putting back: ${causeChain(error)}`)
    }
  }
  return !failed
}

async function release(commit: string) {
  await stopJob(SYNC_LABEL)
  await stopJob(WEB_LABEL)
  swapIn(commit)
  await startJob(WEB_LABEL)
  await waitFor(() => assertRunning(commit))
  await startJob(SYNC_LABEL)
}

function finishDespiteSignals() {
  STOP_SIGNALS.forEach((signal) =>
    process.on(signal, () => console.log(`${signal}: finishing the swap first`))
  )
}

async function releaseOrPutBack(commit: string, previous: string) {
  rmSync(PREVIOUS, { recursive: true, force: true })
  mkdirSync(PREVIOUS)
  finishDespiteSignals()
  try {
    await release(commit)
  } catch (error) {
    console.error(`${commit} failed: ${causeChain(error)}`)
    if (await putBack(previous)) {
      rmSync(PREVIOUS, { recursive: true, force: true })
      throw new Error(`${previous} is running again`)
    }
    process.exitCode = BROKEN_EXIT_CODE
    throw new Error(
      `${previous} did not come back whole, its folders are in ${LIVE} or ${PREVIOUS}`
    )
  }
  rmSync(PREVIOUS, { recursive: true, force: true })
}

async function deploy() {
  assertCleanMain()
  ;[SYNC_LABEL, WEB_LABEL].forEach(assertInstalled)
  const previous = git("rev-parse", "HEAD")
  const commit = fetchNewest()
  console.log(`releasing ${commit} over ${previous}`)
  try {
    buildNext(commit)
    assertCleanMain()
    await releaseOrPutBack(commit, previous)
  } finally {
    removeNext()
  }
  console.log(`${commit} is running`)
}

async function main() {
  takeLock()
  try {
    await deploy()
  } finally {
    rmSync(LOCK, { force: true })
  }
}

main().catch((error: unknown) => {
  console.error(`deploy stopped: ${causeChain(error)}`)
  process.exitCode ??= PREVIOUS_RUNS_EXIT_CODE
})

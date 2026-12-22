import { execFileSync } from "node:child_process"
import {
  existsSync,
  lstatSync,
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
  DETACHED,
  PAUSE_MS,
  SYNC_LABEL,
  WAIT_MS,
  WEB_LABEL,
  assertStaysUp,
  isLoaded,
  plistFile,
  runningPid,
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
const JOURNAL = path.join(RELEASE_DIR, "swap.json")
const GIT_LOCK_WAIT_MS = PAUSE_MS * 10
const PRIVATE_PATH = /^(accounts|data)(\/|$)|^\.env(?!\.example$)/
const BUILT_FOLDERS = ["node_modules", "dist"]
const BRANCH = "main"
const ADDED = "A"
const NOT_ADDED = "a"
const PORT = process.env.PORT || "3000"
const APP_URL = `http://127.0.0.1:${PORT}${BASE_PATH}`
const ANSWER_TIMEOUT_MS = 5000
const HTTP_OK = 200
const HTTP_MOVED = 301
const NO_SUCH_PROCESS = "ESRCH"
const PROBE_SIGNAL = 0
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const
const PREVIOUS_RUNS_EXIT_CODE = 1
const BROKEN_EXIT_CODE = 2

interface Swap {
  previous: string
  commit: string
}

function git(...args: Array<string>) {
  return execFileSync("git", ["--literal-pathspecs", ...args], {
    ...DETACHED,
    cwd: LIVE,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim()
}

function gitPaths(...args: Array<string>) {
  return git(...args)
    .split("\0")
    .filter(Boolean)
}

function gitLock() {
  return path.resolve(LIVE, git("rev-parse", "--git-path", "index.lock"))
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
  if (existsSync(gitLock())) throw new Error(`git is busy: ${gitLock()} exists`)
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

function changedPaths({ previous, commit }: Swap, filter: string) {
  return gitPaths(
    "diff",
    "--name-only",
    "--no-renames",
    `--diff-filter=${filter}`,
    "-z",
    previous,
    commit
  )
}

function assertLeavesPrivateFiles(swap: Swap) {
  const added = changedPaths(swap, ADDED)
  if (added.length === 0) return
  const covered = [
    ...added.filter((name) => PRIVATE_PATH.test(name)),
    ...gitPaths("ls-files", "--others", "-z", "--", ...added),
  ]
  if (covered.length > 0)
    throw new Error(`${swap.commit} would write over ${covered.join(", ")}`)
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

function foldersToPutBack() {
  return BUILT_FOLDERS.filter((name) => existsSync(path.join(PREVIOUS, name)))
}

function putFoldersBack() {
  mkdirSync(NEXT, { recursive: true })
  foldersToPutBack().forEach((name) => {
    if (existsSync(path.join(LIVE, name)))
      rmSync(path.join(NEXT, name), { recursive: true, force: true })
    moveFolder(name, LIVE, NEXT)
    moveFolder(name, PREVIOUS, LIVE)
  })
}

async function clearInterruptedGit() {
  const deadline = Date.now() + GIT_LOCK_WAIT_MS
  const lock = gitLock()
  while (existsSync(lock) && Date.now() < deadline) await sleep(PAUSE_MS)
  rmSync(lock, { force: true })
}

function removeAddedFile(name: string) {
  const file = path.join(LIVE, name)
  if (lstatSync(file, { throwIfNoEntry: false })?.isDirectory() === false)
    rmSync(file)
}

function undoInterruptedMerge(swap: Swap) {
  changedPaths(swap, ADDED).forEach(removeAddedFile)
  const replaced = changedPaths(swap, NOT_ADDED)
  if (replaced.length === 0) return
  git(
    "restore",
    `--source=${swap.previous}`,
    "--staged",
    "--worktree",
    "--",
    ...replaced
  )
}

function assertBetween({ previous, commit }: Swap) {
  const head = git("rev-parse", "HEAD")
  if (head === previous || head === commit) return
  process.exitCode = BROKEN_EXIT_CODE
  throw new Error(
    `${LIVE} moved to ${head} after the cut-off, bring it back to ${previous} or ${commit} first`
  )
}

async function putSourceBack(swap: Swap) {
  await clearInterruptedGit()
  if (git("rev-parse", "HEAD") === swap.previous) undoInterruptedMerge(swap)
  else git("reset", "--keep", swap.previous)
}

function assertPutBack({ previous }: Swap) {
  assertCleanMain()
  const head = git("rev-parse", "HEAD")
  if (head !== previous) throw new Error(`${LIVE} is at ${head}`)
  const missing = foldersToPutBack()
  if (missing.length > 0)
    throw new Error(`${missing.join(", ")} are still in ${PREVIOUS}`)
}

function ask(address: string) {
  return fetch(`${APP_URL}${address}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
  })
}

async function assertExpectedPort() {
  if (!runningPid(WEB_LABEL)) return
  const wrong = `the running page does not answer at ${APP_URL}, set PORT to its port`
  const { status, headers } = await ask("").catch((cause: unknown) => {
    throw new Error(wrong, { cause })
  })
  const target = headers.get("location") ?? ""
  if (status !== HTTP_MOVED || !target.startsWith(`${BASE_PATH}/`))
    throw new Error(wrong)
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
        throw new Error(`no good answer at ${APP_URL} within ${WAIT_MS} ms`, {
          cause,
        })
      await sleep(PAUSE_MS)
    }
  }
}

async function startWeb(check: () => Promise<void>) {
  await startJob(WEB_LABEL)
  await waitFor(check)
}

async function startWorker() {
  await startJob(SYNC_LABEL)
  await assertStaysUp(SYNC_LABEL)
}

async function stopJobs() {
  await stopJob(SYNC_LABEL)
  await stopJob(WEB_LABEL)
}

async function release(commit: string) {
  await stopJobs()
  swapIn(commit)
  await startWeb(() => assertRunning(commit))
  await startWorker()
}

async function restorePrevious(swap: Swap) {
  await stopJobs()
  putFoldersBack()
  await putSourceBack(swap)
  assertPutBack(swap)
  const [web, worker] = [
    await startWeb(assertPage).catch((error: unknown) => error),
    await startWorker().catch((error: unknown) => error),
  ]
  if (web ?? worker) throw web ?? worker
}

function readJournal() {
  if (!existsSync(JOURNAL)) return undefined
  return JSON.parse(readFileSync(JOURNAL, "utf8")) as Swap
}

function openJournal(swap: Swap) {
  writeFileSync(`${JOURNAL}.new`, JSON.stringify(swap))
  renameSync(`${JOURNAL}.new`, JOURNAL)
}

function tidy(...steps: Array<() => void>) {
  try {
    steps.forEach((step) => step())
  } catch (error) {
    console.error(`cannot clean up ${RELEASE_DIR}: ${causeChain(error)}`)
  }
}

function closeSwap() {
  tidy(
    () => rmSync(JOURNAL, { force: true }),
    () => rmSync(PREVIOUS, { recursive: true, force: true })
  )
}

async function putBack(swap: Swap) {
  try {
    await restorePrevious(swap)
  } catch (cause) {
    process.exitCode = BROKEN_EXIT_CODE
    throw new Error(
      `${swap.previous} is not fully running again, the next deploy tries to put it back first`,
      { cause }
    )
  }
  closeSwap()
  console.log(`${swap.previous} is running again`)
}

async function finishDespiteSignals(work: () => Promise<void>) {
  const note = (signal: string) =>
    console.log(`${signal}: finishing the swap first`)
  STOP_SIGNALS.forEach((signal) => process.on(signal, note))
  try {
    await work()
  } finally {
    STOP_SIGNALS.forEach((signal) => process.off(signal, note))
  }
}

async function releaseOrPutBack(swap: Swap) {
  rmSync(PREVIOUS, { recursive: true, force: true })
  mkdirSync(PREVIOUS)
  openJournal(swap)
  try {
    await release(swap.commit)
  } catch (cause) {
    console.error(`${swap.commit} failed: ${causeChain(cause)}`)
    await putBack(swap)
    throw new Error(`${swap.commit} was not released`)
  }
  closeSwap()
}

async function putBackUnfinished() {
  const unfinished = readJournal()
  if (!unfinished) return
  console.log(`an earlier deploy of ${unfinished.commit} was cut off`)
  assertBetween(unfinished)
  await finishDespiteSignals(() => putBack(unfinished))
}

async function deploy() {
  ;[SYNC_LABEL, WEB_LABEL].forEach(assertInstalled)
  await putBackUnfinished()
  assertCleanMain()
  await assertExpectedPort()
  const swap = { previous: git("rev-parse", "HEAD"), commit: fetchNewest() }
  assertLeavesPrivateFiles(swap)
  console.log(`releasing ${swap.commit} over ${swap.previous}`)
  try {
    buildNext(swap.commit)
    assertCleanMain()
    await finishDespiteSignals(() => releaseOrPutBack(swap))
  } finally {
    tidy(removeNext)
  }
  console.log(`${swap.commit} is running`)
}

async function main() {
  takeLock()
  try {
    await deploy()
  } finally {
    tidy(() => rmSync(LOCK, { force: true }))
  }
}

main().catch((error: unknown) => {
  console.error(`deploy stopped: ${causeChain(error)}`)
  process.exitCode ??= PREVIOUS_RUNS_EXIT_CODE
})

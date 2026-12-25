import {
  copyFileSync,
  existsSync,
  mkdirSync,
  statSync,
  truncateSync,
} from "node:fs"
import path from "node:path"
import { readAiConfig } from "../src/ai/config"
import { aiUnsubscribeStep } from "../src/ai/gmail"
import { aiReadingStep, aiRulesStep } from "../src/ai/round"
import { claudeRunner } from "../src/ai/runner"
import { startNightlyCopies } from "../src/backup/nightly"
import { googleAccountDeps } from "../src/gmail/google"
import {
  intervalMs,
  releaseLock,
  runRound,
  startSchedule,
} from "../src/gmail/schedule"
import { causeChain } from "../src/gmail/errors"

const ONCE_FLAG = "--once"
const FAILURE_EXIT_CODE = 1
const CLEAN_EXIT_CODE = 0
const LOG_FILE = "sync.log"
const ROTATED_SUFFIX = ".1"
const MAX_LOG_BYTES = 1024 * 1024
const STOP_SIGNALS = ["SIGTERM", "SIGINT"] as const

const backupMachine = process.env.MAILBOX_BACKUP_MACHINE
const aiConfig = readAiConfig()
const runner = claudeRunner(aiConfig)
const sortRunner = claudeRunner({ ...aiConfig, model: aiConfig.sortModel })
const deps = {
  ...googleAccountDeps(),
  log: stamp,
  applyRules: aiRulesStep(stamp),
  retryUnsubscribes: aiUnsubscribeStep(stamp),
  readStored: aiReadingStep(runner, aiConfig, stamp, sortRunner),
}
const logFile = path.join(deps.config.dataDir, LOG_FILE)

function rotateLog() {
  if (!existsSync(logFile) || statSync(logFile).size < MAX_LOG_BYTES) return
  copyFileSync(logFile, `${logFile}${ROTATED_SUFFIX}`)
  truncateSync(logFile)
}

function stamp(line: string) {
  rotateLog()
  console.log(`${new Date().toISOString()} ${line}`)
}

function stopOn(signal: NodeJS.Signals) {
  process.on(signal, () => {
    releaseLock(deps)
    stamp(`stopped by ${signal}`)
    process.exit(CLEAN_EXIT_CODE)
  })
}

async function main() {
  mkdirSync(deps.config.dataDir, { recursive: true })
  STOP_SIGNALS.forEach(stopOn)
  if (!process.argv.includes(ONCE_FLAG)) {
    stamp(`sync every ${deps.config.syncIntervalMinutes} minutes`)
    startSchedule(deps)
    if (backupMachine)
      startNightlyCopies(
        { machine: backupMachine, dataDir: deps.config.dataDir, log: stamp },
        intervalMs(deps)
      )
    return
  }
  const result = await runRound(deps)
  if (result.state === "done") stamp("round done")
}

main().catch((error: unknown) => {
  stamp(`sync stopped: ${causeChain(error)}`)
  process.exit(FAILURE_EXIT_CODE)
})

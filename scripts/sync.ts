import { googleAccountDeps } from "../src/gmail/google"
import { runRound, startSchedule } from "../src/gmail/schedule"
import { causeChain } from "../src/gmail/errors"

const ONCE_FLAG = "--once"
const FAILURE_EXIT_CODE = 1

function stamp(line: string) {
  console.log(`${new Date().toISOString()} ${line}`)
}

async function main() {
  const deps = { ...googleAccountDeps(), log: stamp }
  if (!process.argv.includes(ONCE_FLAG)) {
    stamp(`sync every ${deps.config.syncIntervalMinutes} minutes`)
    startSchedule(deps)
    return
  }
  const result = await runRound(deps)
  stamp(`round ${result.state}`)
}

main().catch((error: unknown) => {
  stamp(`sync stopped: ${causeChain(error)}`)
  process.exit(FAILURE_EXIT_CODE)
})

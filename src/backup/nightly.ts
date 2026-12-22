import { causeChain } from "../gmail/errors"
import { hasCopy, sendCopy } from "./machine"
import { takeSnapshot } from "./snapshot"

const NIGHT_STARTS_AT_HOUR = 3

export interface NightlyCopy {
  machine: string
  dataDir: string
  log: (line: string) => void
  now?: () => number
}

export function nightOf(time: number) {
  const night = new Date(time)
  if (night.getHours() < NIGHT_STARTS_AT_HOUR) night.setDate(night.getDate() - 1)
  return [night.getFullYear(), night.getMonth() + 1, night.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-")
}

export function nightlyCopy({ machine, dataDir, log, now = Date.now }: NightlyCopy) {
  let copiedNight = ""
  let lastProblem = ""
  let copying = false

  async function copy(night: string) {
    if (!(await hasCopy(machine, night))) {
      const kept = await sendCopy(machine, night, takeSnapshot(dataDir))
      log(`database copy ${night} is on ${machine}, ${kept} kept`)
    }
    copiedNight = night
    lastProblem = ""
  }

  return async () => {
    const night = nightOf(now())
    if (copying || night === copiedNight) return
    copying = true
    try {
      await copy(night)
    } catch (error) {
      const problem = causeChain(error)
      if (problem !== lastProblem)
        log(`database copy ${night} not made, tried again every round: ${problem}`)
      lastProblem = problem
    } finally {
      copying = false
    }
  }
}

export function startNightlyCopies(options: NightlyCopy, everyMs: number) {
  const copy = nightlyCopy(options)
  void copy()
  setInterval(copy, everyMs)
}

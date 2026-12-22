import { setImmediate as nextTurn } from "node:timers/promises"

interface Sleeper {
  at: number
  wake: () => void
}

export class VirtualClock {
  private sleepers: Array<Sleeper> = []

  constructor(private time: number) {}

  now = () => this.time

  pause = (ms: number) =>
    new Promise<void>((wake) => this.sleepers.push({ at: this.time + ms, wake }))

  moveTo(time: number) {
    this.time = Math.max(this.time, time)
  }

  async run<T>(work: Promise<T>): Promise<T> {
    const state = { ended: false }
    const watched = work.finally(() => (state.ended = true))
    watched.catch(() => undefined)
    while (!state.ended) {
      await nextTurn()
      if (this.sleepers.length === 0) continue
      const next = this.sleepers.reduce((a, b) => (b.at < a.at ? b : a))
      this.sleepers.splice(this.sleepers.indexOf(next), 1)
      this.moveTo(next.at)
      next.wake()
    }
    return watched
  }
}

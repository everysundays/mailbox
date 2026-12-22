const RealDate = Date
const ahead = Number(process.env.FAKE_CLOCK_AHEAD_MS ?? 0)

class AheadDate extends RealDate {
  constructor(...args: Array<unknown>) {
    if (args.length === 0) super(RealDate.now() + ahead)
    else super(...(args as [number]))
  }

  static now() {
    return RealDate.now() + ahead
  }
}

globalThis.Date = AheadDate as DateConstructor

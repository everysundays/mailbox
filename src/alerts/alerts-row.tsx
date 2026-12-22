import { useEffect, useState } from "react"
import { ALERTS_COPY } from "@/alerts/copy"
import type { AlertDevice, AlertState } from "@/alerts/device"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

const NOTES = new Map<AlertState | undefined, string>([
  ["impossible", ALERTS_COPY.impossible],
  ["blocked", ALERTS_COPY.blocked],
  ["noWatcher", ALERTS_COPY.noWatcher],
])

function report(cause: unknown) {
  console.error(new Error("the alert setting failed", { cause }))
}

export function AlertsRow({ device }: { device: AlertDevice }) {
  const [state, setState] = useState<AlertState>()
  const [running, setRunning] = useState(false)
  const note = NOTES.get(state)

  useEffect(() => {
    device.state().then(setState, report)
  }, [device])

  const turnOn = async () => {
    setRunning(true)
    try {
      setState(await device.turnOn())
    } catch (cause) {
      report(cause)
    } finally {
      setRunning(false)
    }
  }

  return (
    <section className="px-3 pb-4">
      <Card className="py-0">
        <CardContent className="px-4">
          <div className="flex min-h-15 items-center gap-3 py-2 text-sm" data-testid="alerts-row">
            <div className="min-w-0 flex-1">
              <p>{ALERTS_COPY.title}</p>
              {note && <p className="text-muted-foreground">{note}</p>}
            </div>
            {state === "on" && <p className="shrink-0 text-muted-foreground">{ALERTS_COPY.on}</p>}
            {state === "off" && (
              <Button variant="outline" className="h-11" disabled={running} onClick={() => void turnOn()}>
                {ALERTS_COPY.turnOn}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </section>
  )
}

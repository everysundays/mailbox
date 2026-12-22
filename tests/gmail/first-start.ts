import { DatabaseSync, StatementSync } from "node:sqlite"
import { hasStore } from "@/gmail/store"

const [dataDir, accountId, point = "", startAt = "0"] = process.argv.slice(2)

function killed() {
  process.kill(process.pid, "SIGKILL")
}

function killAtRow(target: number) {
  const run = StatementSync.prototype.run
  let rows = 0
  StatementSync.prototype.run = function (this: StatementSync, ...values: Parameters<typeof run>) {
    rows += 1
    if (rows === target) killed()
    return run.apply(this, values)
  } as typeof run
}

function killAroundCommit(moment: string) {
  const exec = DatabaseSync.prototype.exec
  DatabaseSync.prototype.exec = function (this: DatabaseSync, sql: string) {
    if (sql === "COMMIT" && moment === "before-commit") killed()
    exec.call(this, sql)
    if (sql === "COMMIT" && moment === "after-commit") killed()
  }
}

if (point.startsWith("row-")) killAtRow(Number(point.slice("row-".length)))
else if (point) killAroundCommit(point)

while (Date.now() < Number(startAt)) continue
if (!hasStore(dataDir, accountId)) throw new Error("the old account was not moved")

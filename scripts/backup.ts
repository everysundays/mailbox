import path from "node:path"
import { fetchCopy } from "../src/backup/machine"
import { assertNoDatabase, countRows, placeSnapshot } from "../src/backup/snapshot"

const BACKUP_MACHINE = process.env.MAILBOX_BACKUP_MACHINE || "jingjork"

const [action, folder, night] = process.argv.slice(2)
if (action !== "restore" || !folder)
  throw new Error("Use: backup.ts restore <folder> [date of the copy]")

const dataDir = path.resolve(folder)
assertNoDatabase(dataDir)
const { name, bytes } = await fetchCopy(BACKUP_MACHINE, night)
placeSnapshot(dataDir, bytes)
console.log(`restored ${name} into ${dataDir}: ${JSON.stringify(countRows(dataDir))}`)

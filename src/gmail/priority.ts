import { openDatabase } from "./database"

export function lowPrioritySenders(dataDir: string): Set<string> {
  const db = openDatabase(dataDir)
  try {
    const rows = db.prepare("SELECT sender_id FROM low_priority_senders").all() as unknown as Array<{ sender_id: string }>
    return new Set(rows.map((row) => row.sender_id))
  } finally {
    db.close()
  }
}

export function saveLowPriority(dataDir: string, senderId: string, low: boolean) {
  const db = openDatabase(dataDir)
  try {
    db.prepare(
      low
        ? "INSERT INTO low_priority_senders (sender_id) VALUES (?) ON CONFLICT DO NOTHING"
        : "DELETE FROM low_priority_senders WHERE sender_id = ?"
    ).run(senderId)
  } finally {
    db.close()
  }
}

import type { DatabaseSync } from "node:sqlite"

export const SHARED_RULES_SCHEMA = `
CREATE TABLE shared_rules (
  sender_id TEXT PRIMARY KEY,
  rule TEXT NOT NULL
);
`

const LEAST_DELETING_FIRST = "CASE rule WHEN 'keep' THEN 0 WHEN 'drop' THEN 2 ELSE 1 END"

export function readRules(db: DatabaseSync): Map<string, string> {
  const rows = db
    .prepare("SELECT sender_id, rule FROM shared_rules")
    .all() as unknown as Array<{ sender_id: string; rule: string }>
  return new Map(rows.map((row) => [row.sender_id, row.rule]))
}

export function writeRule(db: DatabaseSync, senderId: string, rule: string | undefined) {
  if (rule === undefined) {
    db.prepare("DELETE FROM shared_rules WHERE sender_id = ?").run(senderId)
    return
  }
  db.prepare(
    `INSERT INTO shared_rules (sender_id, rule) VALUES (?, ?)
     ON CONFLICT(sender_id) DO UPDATE SET rule = excluded.rule`
  ).run(senderId, rule)
}

export function shareEveryAccountsRules(db: DatabaseSync) {
  db.exec(
    `INSERT OR IGNORE INTO shared_rules (sender_id, rule)
     SELECT sender_id, rule FROM sender_rules ORDER BY ${LEAST_DELETING_FIRST}`
  )
}

export function shareAccountRules(db: DatabaseSync, accountId: string) {
  db.prepare(
    `INSERT OR IGNORE INTO shared_rules (sender_id, rule)
     SELECT sender_id, rule FROM sender_rules
     WHERE account = (SELECT id FROM accounts WHERE account_id = ?)`
  ).run(accountId)
}

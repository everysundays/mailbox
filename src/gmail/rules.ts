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

export function hasAccountRules(db: DatabaseSync) {
  return db.prepare("SELECT 1 FROM sender_rules LIMIT 1").get() !== undefined
}

export function takeAccountRules(db: DatabaseSync) {
  db.exec(
    `INSERT INTO shared_rules (sender_id, rule)
     SELECT sender_id, rule FROM sender_rules WHERE true ORDER BY ${LEAST_DELETING_FIRST}
     ON CONFLICT(sender_id) DO UPDATE SET rule = excluded.rule WHERE shared_rules.rule = 'drop';
     DELETE FROM sender_rules;`
  )
}

export function takeLateRules(db: DatabaseSync) {
  db.exec(
    `INSERT OR IGNORE INTO shared_rules (sender_id, rule)
     SELECT sender_id, rule FROM sender_rules WHERE rule <> 'drop';
     DELETE FROM sender_rules;`
  )
}

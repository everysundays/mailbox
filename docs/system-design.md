# mailbox: system design

Code base: b99518c. One user, the owner. Machine: singkal.

## Decisions
1. Clearing and finding documents cover all mail, old mail included, every account.
2. With the app closed the machine fetches every 15 minutes, reads new mail and trashes mail of "ลบเสมอ" senders.
3. Alerts are app notifications, only when mailbox itself stops working.
4. The เมล page is the daily summary; nothing else is sent.
5. ไว้ทีหลัง opens a calendar; the user picks the day the card returns.
6. The text of all mail, bank and tax mail included, may be sent to Claude.
7. Sender rules survive the loss of singkal's disk.

## Path
1. Opens mailbox on the phone.
2. Adds a Gmail account in ตั้งค่า: sign-in, first fetch of all mail, existing rules apply.
3. Nobody does anything: every 15 minutes fetch changes, sort and summarise, apply ลบเสมอ, record health.
4. Opens เมล and reads who says what.
5. ตอบ: types the gist, sees the draft, sends; the card leaves for good.
6. ไว้ทีหลัง: picks a day; the card returns that day.
7. Decides new senders: เก็บเสมอ / ให้ดู / ลบเสมอ / เลิกรับ, for all accounts, now and future.
8. เคลียร์: clears a sender, can undo.
9. Finds a receipt, transfer, bank or tax paper.
10. Gets a notification when mailbox stops working.

## Shape
Web process and worker process, one SQLite database (WAL, busy timeout) behind one store interface. Picked over one process: a slow or failing round cannot stall the screen, and `scripts/sync.ts`, `scripts/service.ts` and the launchd template already are this split.

- Data: accounts, messages (fetched headers), readings (kind, action, summary), message state (replied, snoozed until), sender rules (one set for all accounts), unsubscribes, command log, heartbeat. Readings and state are kept apart from fetched headers, so a refetch never erases them.
- Writers: fetched mail and readings are the worker's; rules, snooze and replies are the web's.
- Fetch: no cap, resumable, never clears the store first. A backlog is read a bounded number per round; new mail is read in its own round. New mail gets body, summary and kind; older mail gets kind from sender and subject. Unread by the machine stays guarded.
- Retention: headers and readings while Gmail has the mail, no bodies; command log 1 year; database copy every night to jingjork, 14 kept.
- Services: web and worker as launchd agents that start at login and restart; settings are read by the program. TLS by `tailscale serve`.
- Deploy: the kitchen's release, with a health address returning the running commit and the age of the last round.
- Alerts: web push to the installed app. A dead machine cannot report itself, so a watcher on jingjork checks singkal and reports.

## Proof on singkal
| Part | Proof |
|---|---|
| Worker | running under launchd; heartbeat newer than 20 minutes with the app closed; comes back after being killed |
| Fetch | stored count per account equals the count of listed message ids |
| Reading | the unread-by-machine count falls each round to 0 |
| Rules | mail of an automated sender marked ลบเสมอ is trashed within one round; the command log shows it |
| Database | both processes write during a backfill with no "database is locked" |
| Backup | the newest copy restored into a test folder has the same rule count |
| Alert | worker stopped: one notification is sent |

## E2E and demo
E2E: built web and worker against the fake Gmail and fake AI of `tests/`, one real database file, a browser walking the path; each card that changes the path extends it. Demo: the built app on example mail, no real account touched.

## Not checked
Whether the Google consent screen is in testing state (sign-ins would then expire after 7 days). Gmail total count per account.

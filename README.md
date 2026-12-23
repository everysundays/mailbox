# mailbox

mailbox is a private tool built by its owner for personal use only. It reads mail in the owner's own Gmail accounts and produces a daily summary for the owner. It is not offered to anyone else.

## Privacy

See the [privacy policy](https://github.com/everysundays/mailbox/blob/main/PRIVACY.md).

## Contact

everysundays@gmail.com

## Run

Requires Node.js 22 or newer and npm.

```bash
npm ci
npm run dev        # http://127.0.0.1:3000/mailbox/
npm run build
npm start          # serves the build on http://127.0.0.1:3000/mailbox/
npm run demo       # example mail on http://127.0.0.1:3100/mailbox/, no account and no settings file
npm run typecheck
npm test
```

`npm test` opens the built app in Google Chrome, so Chrome has to be installed.

The app lives under the base path `/mailbox` (set once in `src/base-path.ts`). Pages, assets, server functions and the API routes are all served under it.

Both servers listen on 127.0.0.1 port 3000 only. If the port is taken they stop with an error instead of moving to another port.

A proxy in front must forward `/mailbox/...` to `http://127.0.0.1:3000/mailbox/...` and keep the `/mailbox` prefix.

## Install on the machine

```bash
npm run install:all     # mail fetching, the web app, and the link; safe to run again
npm run serve:install   # only the link, and moves it from the old caddy to tailscale serve
npm run serve:restore   # moves the link back to the old caddy
```

The link is `https://<host>:5443/mailbox`, open inside the tailnet only. `tailscale serve` holds it, renews its certificate and brings it back after a restart. No other port is touched.

- `install:all` changes nothing on 5443 when the link is already served, and leaves a running mailbox caddy alone.
- `serve:install` stops the caddy once `tailscale serve` has 5443, and starts it again if the link does not answer.
- A change on 5443 may ask for the sudo password. Without a terminal it stops with a message.
- `serve:restore` changes nothing when the caddy cannot take over, for example when its certificate has expired.

## Health

`GET /mailbox/api/health` answers 200 when mail is being fetched and 503 when it is not, with no mail or account data:

```json
{ "commit": "<40 characters>", "healthy": true, "lastRoundAgeSeconds": 312, "summarising": "ok" }
```

- `commit`: the commit the running build was made from, with `-dirty` when it had uncommitted changes.
- `lastRoundAgeSeconds`: the time since the last good fetch of the account that has waited longest for one. An account not fetched yet counts from when it was added. `null` when nothing was fetched yet or there is no account.
- `healthy`: the age is at most 30 minutes. A round starts every 15 minutes. A round that still runs when the next one is due makes that one wait 15 minutes more.
- `summarising`: `failing` when every `claude` call of an account's last round that had calls failed, `unknown` before the first call. It does not change `healthy`.

## A round

1. Every account gets the changes since its last round, new mail first. Together they take about a quarter of the 15 minutes; changes left over stay in `fetch_queue`.
2. Older mail is fetched until minute 12, every account at the same time, at most 150 mails a minute for each, half of what Gmail allows. All of it is stored, over as many rounds as it takes. Once a day the list of Gmail is compared again with what is stored.
3. Meanwhile `claude` reads the mail of the last 7 days (`MAILBOX_RECENT_DAYS`), 3 at a time, newest first, in turn with mail that failed before.
4. Next to that it sorts older mail by sender and subject only, 100 lines a call and at most 4 calls a round. Mails with the same sender line whose subjects differ only in numbers are one line. A line without a usable answer is asked again in smaller calls, and after the fifth time its kind stays unknown.
5. Always-delete rules run last, for an account whose changes are all fetched. They trash older mail by the kind guessed from sender and subject, as `unsub` on the first page and the clear page do. Mail without a kind stays, and so does mail of a government address that `claude` has not read. A guessed kind alone never sends an unsubscribe request from the first page.

No `claude` call starts in the last 3 minutes before the next round; what is left waits for a later one. `data/sync.log` tells for every round how many mails Gmail lists, how many are left to fetch, and how many are left to read and to sort.

- `MAILBOX_CLAUDE_SORT_MODEL`: the model that sorts older mail, `haiku` when not set.
- `MAILBOX_AI_SORT_CALLS_PER_ROUND`: the most calls for that in one round, `4` when not set.

## Alerts

A second machine, `jingjork`, checks the health address every 5 minutes and sends the phone one alert when mailbox stops and one when it is back.

```bash
npm run watcher:install     # on this machine, in the live folder; needs ssh to jingjork; safe to run again
npm run watcher:uninstall   # stops it and removes its folder, its key and the address of the phone
```

Then open the installed app on the phone, go to ตั้งค่า and tap เปิด. The next check on `jingjork` copies the address of the phone.

- `watcher:install` builds one file, copies it to `~/.local/share/mailbox-watcher` on `jingjork` and starts it there with launchd. A release does not update it: run the command again after a change in `watcher/`.
- The private key and the state stay in that folder, readable by its owner only. This machine keeps the public key and the address of the phone in the data folder.
- A bad answer counts only when it is still bad a minute later, and no answer counts only while `jingjork` itself is on the tailnet. While `jingjork` sleeps nothing is checked.
- An alert that could not be sent is tried again at the next check. One phone gets the alerts: the last one that turned them on.
- `watcher.log` in that folder tells what was sent, without keys or addresses.
- `MAILBOX_WATCHER_MACHINE` names another machine than `jingjork`.

## Nightly copy

The worker copies `data/mailbox.sqlite` to `~/.local/share/mailbox-backup` on `jingjork`, over ssh, once for every night from 3:00, and keeps the 14 newest. When `jingjork` does not answer, every round tries again until it does. Sign-in tokens are not copied. A copy arrives under its real name only when its checksum is right, and a database without accounts is not copied.

```bash
npm run backup:restore <folder>               # the newest copy, as <folder>/mailbox.sqlite, with its counts
npm run backup:restore <folder> 2026-01-31    # the copy of that night
```

- It never writes over a database that is there. On a new disk, restore into `data` before the services start for the first time, then sign in to the accounts again.
- Only the installed worker copies: `MAILBOX_BACKUP_MACHINE` in its launchd file names the machine. A worker started by hand does not.

## Deploy

`npm run deploy` in the live folder releases the newest `main`. Both services must be installed (`npm run web:install`, `npm run service:install`).

It builds in `<folder>.release` while the old version runs, stops the worker and the web, swaps `node_modules` and `dist`, moves the folder to the new commit, starts the web, waits until the health address answers the new commit, starts the worker, and watches for 10 seconds that its process stays up. It needs a clean folder on `main`, and `PORT` when the web does not listen on 3000. It refuses a release that carries files over ones git ignores.

- Exit 0: the new version is running, also when cleaning up afterwards failed.
- Exit 1: the previous version is running. Either nothing was stopped, or the new version failed and the previous one was put back. When the message says that another deploy is running, look at that one first.
- Exit 2: the previous version is not fully running again; the message says why.

A deploy that was cut off, or that ended with 2, is put back by the next `npm run deploy` before it releases anything. It stops with 2 when the folder has moved to a commit that belongs to neither version.

The installed launchd files are not changed: after a change in `launchd/`, run the two install commands again. Putting back restores code, not data.

The first start of the version with the one database, `data/mailbox.sqlite`, copies every old `data/<account>.sqlite` into it while the other service waits (`npm run deploy` stops both during the swap), and leaves the old files unchanged until their account is removed. An older version put back after that goes on from those old files, without anything saved since the copy, and the next release does not copy them again: to keep what the older version saved, stop both services and move `data/mailbox.sqlite*` out of `data/` before that release.

## Google sign-in

Set `GOOGLE_REDIRECT_URI` in `.env` to the callback under the base path, and register the same address in the Google Cloud OAuth client:

```
GOOGLE_REDIRECT_URI=https://<host>:5443/mailbox/api/accounts/callback
```

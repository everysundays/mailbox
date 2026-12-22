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

The app lives under the base path `/mailbox` (set once in `src/base-path.ts`). Pages, assets, server functions and the API routes are all served under it.

Both servers listen on 127.0.0.1 port 3000 only. If the port is taken they stop with an error instead of moving to another port.

A proxy in front must forward `/mailbox/...` to `http://127.0.0.1:3000/mailbox/...` and keep the `/mailbox` prefix.

## Health

`GET /mailbox/api/health` answers 200 when mail is being fetched and 503 when it is not, with no mail or account data:

```json
{ "commit": "<40 characters>", "healthy": true, "lastRoundAgeSeconds": 312, "summarising": "ok" }
```

- `commit`: the commit the running build was made from, with `-dirty` when it had uncommitted changes.
- `lastRoundAgeSeconds`: the age of the last mail round for the account that waited longest. An account whose fetch fails counts from its last good fetch. `null` when there was no round or no account.
- `healthy`: the age is at most 30 minutes.
- `summarising`: `failing` when every `claude` call of an account's last round failed, `unknown` before the first round. It does not change `healthy`.

## Deploy

`npm run deploy` in the live folder releases the newest `main`. Both services must be installed (`npm run web:install`, `npm run service:install`).

It builds in `<folder>.release` while the old version runs, stops the worker and the web, swaps `node_modules` and `dist`, moves the folder to the new commit, starts the web, waits until the health address answers the new commit, and starts the worker. It needs a clean folder on `main`, and `PORT` when the web does not listen on 3000.

- Exit 0: the new version is running.
- Exit 1: the previous version is running. Either nothing was stopped, or the new version failed and the previous one was put back.
- Exit 2: neither version came back whole.

The installed launchd files are not changed: after a change in `launchd/`, run the two install commands again. Putting back restores code, not data.

## Google sign-in

Set `GOOGLE_REDIRECT_URI` in `.env` to the callback under the base path, and register the same address in the Google Cloud OAuth client:

```
GOOGLE_REDIRECT_URI=https://<host>/mailbox/api/accounts/callback
```

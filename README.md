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

## Google sign-in

Set `GOOGLE_REDIRECT_URI` in `.env` to the callback under the base path, and register the same address in the Google Cloud OAuth client:

```
GOOGLE_REDIRECT_URI=https://<host>:5443/mailbox/api/accounts/callback
```

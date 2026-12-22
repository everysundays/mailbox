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

## Google sign-in

Set `GOOGLE_REDIRECT_URI` in `.env` to the callback under the base path, and register the same address in the Google Cloud OAuth client:

```
GOOGLE_REDIRECT_URI=https://<host>/mailbox/api/accounts/callback
```

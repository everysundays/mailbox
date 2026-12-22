import { syncAccount } from "@/gmail/accounts"
import { readGmailConfig } from "@/gmail/config"
import { FakeGmail, fakeMessage } from "./fake-gmail"

const [accountsDir, dataDir, accountId, killAt, ...ids] = process.argv.slice(2)

const gmail = new FakeGmail(ids.map((id) => fakeMessage(id)))
gmail.history = [{ historyId: "101", changedIds: ["a", ...ids], deletedIds: [] }]
const working = gmail.getMessage.bind(gmail)
let fetches = 0
gmail.getMessage = async (id) => {
  fetches += 1
  if (fetches === Number(killAt)) process.kill(process.pid, "SIGKILL")
  return working(id)
}

await syncAccount(
  {
    config: readGmailConfig({ MAILBOX_ACCOUNTS_DIR: accountsDir, MAILBOX_DATA_DIR: dataDir }),
    apiFor: () => gmail,
  },
  accountId
)

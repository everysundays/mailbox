import { saveSenderRules, withStore } from "@/gmail/store"

const [dataDir, accountId, writer, rounds] = process.argv.slice(2)

for (let round = 0; round < Number(rounds); round += 1) {
  const id = `${writer}-${round}`
  withStore(dataDir, accountId, (store) => {
    store.upsertMessage({
      id,
      threadId: `thread-${id}`,
      sender: `${writer}@example.test`,
      subject: id,
      labels: ["INBOX"],
      snippet: id,
      listUnsubscribe: "",
      listUnsubscribePost: "",
      date: round,
    })
  })
  saveSenderRules(dataDir, [[id, "keep"]])
}

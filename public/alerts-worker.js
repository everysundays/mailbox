const APP = "/mailbox/"
const ICON = `${APP}icons/icon-192.png`
const UNREADABLE_ALERT = { title: "mailbox" }

function readAlert(data) {
  try {
    return data.json()
  } catch {
    return UNREADABLE_ALERT
  }
}

function showAlert({ title, tag }) {
  return self.registration.showNotification(title, { tag, icon: ICON })
}

async function openApp() {
  const [app] = await self.clients.matchAll({ type: "window" })
  return app ? app.focus() : self.clients.openWindow(APP)
}

self.addEventListener("push", (event) => {
  event.waitUntil(showAlert(readAlert(event.data)))
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(openApp())
})

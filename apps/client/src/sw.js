import { clientsClaim } from 'workbox-core'
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import {
  isNotificationData,
  removeNotifications,
  showPushNotification,
} from './lib/push-notifications'
import { readToken } from './lib/tokens'

const WATCHING_TIMEOUT = 1000

clientsClaim()

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

if (
  import.meta.env.PROD &&
  new URL(self.location.href).searchParams.has('pwa')
) {
  precacheAndRoute(
    self.__WB_MANIFEST.filter((entry) => entry.url !== 'manifest.webmanifest')
  )
  cleanupOutdatedCaches()
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('/index.html'), {
      denylist: [/^\/api\//],
    })
  )
}

self.addEventListener('push', (event) => {
  event.waitUntil(showPushed(event.data))
})

async function showPushed(data) {
  const message = readMessage(data)
  if (message === null) {
    await self.registration.showNotification('OffSite', { data: null })
    return
  }
  if (message.type === 'dismiss') {
    await removeNotifications(
      self.registration,
      (entry) =>
        entry.machine === message.machineId &&
        entry.notification.tag === message.tag
    )
    return
  }
  if (!message.whileVisible && (await watching(message))) {
    return
  }
  const machines = (await stored('/machines')) ?? []
  const machine = machines.find((item) => item.id === message.machineId)
  await showPushNotification(
    self.registration,
    message.machineId,
    message,
    machine?.addresses[0] ?? null
  )
}

async function watching(message) {
  const windows = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  })
  const answers = await Promise.all(
    windows
      .filter((window) => window.focused)
      .map((window) => askWatching(window, message))
  )
  return answers.includes(true)
}

function askWatching(window, message) {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(false), WATCHING_TIMEOUT)
    channel.port1.onmessage = (event) => {
      clearTimeout(timer)
      resolve(event.data === true)
    }
    window.postMessage(
      {
        type: 'watching',
        machine: message.machineId,
        sessionId: message.target.sessionId,
      },
      [channel.port2]
    )
  })
}

function readMessage(data) {
  if (!data) {
    return null
  }
  try {
    return data.json()
  } catch {
    return null
  }
}

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(renewSubscription(event))
})

async function renewSubscription(event) {
  const keys = await stored('/push-keys')
  if (!keys) {
    return
  }
  const machines = (await stored('/machines')) ?? []
  const subscription =
    event.newSubscription ??
    (await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keys.publicKey,
    }))
  await Promise.allSettled(
    machines.map(async (machine) => {
      if (event.oldSubscription) {
        await call(machine, 'push.unsubscribe', {
          endpoint: event.oldSubscription.endpoint,
        })
      }
      await call(machine, 'push.subscribe', {
        subscription: subscription.toJSON(),
        ...keys,
        machine: machine.id,
      })
    })
  )
}

async function stored(path) {
  const cache = await caches.open('offsite-worker')
  const response = await cache.match(path)
  return response ? response.json() : null
}

async function call(machine, method, params) {
  let failure
  for (const address of machine.addresses) {
    try {
      return await callAddress(address, machine.id, method, params)
    } catch (error) {
      failure ??= error
    }
  }
  throw failure
}

async function callAddress(address, id, method, params) {
  const token = await readToken(id)
  return await new Promise((resolve, reject) => {
    const socket = new WebSocket(`${address.replace(/^http/, 'ws')}/ws`)
    socket.onopen = () =>
      socket.send(JSON.stringify(token === undefined ? {} : { key: token }))
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data)
      if (message.type === 'welcome') {
        socket.send(JSON.stringify({ id: 1, method, params }))
        return
      }
      if (message.type !== 'reply') {
        return
      }
      socket.close()
      if ('error' in message) {
        reject(new Error(message.error))
      } else {
        resolve(message.result)
      }
    }
    socket.onclose = (event) =>
      reject(
        new Error(
          event.reason === ''
            ? 'offsite closed the connection'
            : `offsite closed the connection: ${event.reason}`
        )
      )
  })
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    Promise.all([
      clickNotification(event.notification.data, event.action),
      reportSeen(event.notification.data),
    ])
  )
})

self.addEventListener('notificationclose', (event) => {
  event.waitUntil(reportSeen(event.notification.data))
})

async function reportSeen(data) {
  if (!isNotificationData(data)) {
    return
  }
  const browser = await stored('/browser')
  if (browser === null) {
    return
  }
  const senders = new Set(data.digest.map((item) => item.machine))
  const machines = (await stored('/machines')) ?? []
  await Promise.allSettled(
    machines
      .filter((machine) => senders.has(machine.id))
      .map((machine) => call(machine, 'notifications.used', { browser }))
  )
}

async function clickNotification(data, actionId) {
  if (!isNotificationData(data)) {
    await openTarget(null, null)
    return
  }
  const action = data.notification.actions.find((item) => item.id === actionId)
  if (action?.kind === 'run') {
    const machines = (await stored('/machines')) ?? []
    const machine = machines.find((item) => item.id === data.machine)
    try {
      await call(machine, 'notifications.act', {
        id: data.notification.id,
        action: action.id,
      })
      return
    } catch (error) {
      console.error('could not run the notification action', error)
    }
  }
  await openTarget(data.machine, data.notification)
}

async function openTarget(machine, notification) {
  const windows = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  })
  const message =
    notification === null ? null : pageMessage(machine, notification)
  const page = windows[0]
  if (page) {
    if (message !== null) {
      page.postMessage(message)
    }
    await page.focus()
    return
  }
  await self.clients.openWindow(
    notification === null ? '/' : targetUrl(machine, notification.target)
  )
}

function pageMessage(machine, notification) {
  return {
    type: 'openSession',
    machine,
    project: notification.target.projectId,
    worktree: notification.target.worktreeId,
    sessionId: notification.target.sessionId,
  }
}

function targetUrl(machine, target) {
  const params = new URLSearchParams()
  params.set('machine', machine)
  params.set('project', target.projectId)
  if (target.worktreeId !== null) {
    params.set('worktree', target.worktreeId)
  }
  params.set('session', target.sessionId)
  return `/?${params}`
}

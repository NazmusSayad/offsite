import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  AlertCircleIcon,
  BadgeQuestionMarkIcon,
  CheckmarkCircle03Icon,
  Notification01Icon,
  ShieldAlertIcon,
} from '@hugeicons/core-free-icons'
import { type Project, projectInitials } from '@offsite/core/projects'
import { NOTIFICATION_STATES, type NotificationState } from '@offsite/core/push'
import { and, eq, isNull } from 'drizzle-orm'
import sharp from 'sharp'
import { logger } from '../lib/log.ts'
import { db } from '../storage/db.ts'
import { notificationIcons } from '../storage/schema.ts'
import { FAINT_OPACITY, tintedLogo } from './notification-logo.ts'
import { projectLogo, projects } from './projects.ts'

const log = logger.withTag('notification-icons')

export const ICON_VERSION = 2
const ICON_ROUTE = '/api/notification-icon/'
const ICON_SIZE = 192
const STATUS_SIZE = 157
const STATUS_STROKE = 1.75
const MARK_CENTER = 136
const MARK_SIZE = 59
const MARK_GAP = 8
const MARK_RADIUS = MARK_SIZE / 4

const statuses = {
  done: { icon: CheckmarkCircle03Icon, color: '#94da5b' },
  asks: { icon: BadgeQuestionMarkIcon, color: '#eeb04d' },
  approve: { icon: ShieldAlertIcon, color: '#eeb04d' },
  'not-sent': { icon: AlertCircleIcon, color: '#f94f62' },
  push: { icon: Notification01Icon, color: '#6cbcfe' },
}

export function notificationIconPath(
  projectId: string,
  state: NotificationState
) {
  return `${ICON_ROUTE}${projectId}/${state}?version=${ICON_VERSION}`
}

export async function serveNotificationIcon(
  pathname: string,
  request: IncomingMessage,
  response: ServerResponse
) {
  const parts = pathname.slice(ICON_ROUTE.length).split('/')
  const state = NOTIFICATION_STATES.find((item) => item === parts[1])
  if (
    !pathname.startsWith(ICON_ROUTE) ||
    parts.length !== 2 ||
    state === undefined
  ) {
    response.statusCode = 404
    response.end('not found')
    return
  }
  try {
    const icon = await notificationIcon(parts[0], state)
    const etag = `"${createHash('sha256').update(icon).digest('base64url')}"`
    response.setHeader('cache-control', 'private, max-age=3600')
    response.setHeader('etag', etag)
    response.setHeader('access-control-allow-origin', '*')
    if (request.headers['if-none-match'] === etag) {
      response.statusCode = 304
      response.end()
      return
    }
    response.setHeader('content-type', 'image/png')
    response.end(icon)
  } catch (error) {
    log.warn('could not serve the notification icon:', error)
    response.statusCode = 500
    response.end('could not draw the notification icon')
  }
}

async function notificationIcon(projectId: string, state: NotificationState) {
  const found = projects().find((item) => item.id === projectId)
  const project = found === undefined || found.scratch ? null : found
  const saved = db
    .select()
    .from(notificationIcons)
    .where(
      and(
        project === null
          ? isNull(notificationIcons.projectId)
          : eq(notificationIcons.projectId, project.id),
        eq(notificationIcons.state, state),
        eq(notificationIcons.version, ICON_VERSION)
      )
    )
    .get()
  if (saved !== undefined) {
    return saved.image
  }
  const mark =
    project === null ? null : await projectMark(project, statuses[state].color)
  const status = statusSvg(state)
  const cut = MARK_SIZE + MARK_GAP * 2
  const body =
    mark === null
      ? status
      : `<defs><mask id="cut"><rect width="${ICON_SIZE}" height="${ICON_SIZE}" fill="#fff"/><rect x="${MARK_CENTER - cut / 2}" y="${MARK_CENTER - cut / 2}" width="${cut}" height="${cut}" rx="${MARK_RADIUS + MARK_GAP}" fill="#000"/></mask></defs><g mask="url(#cut)">${status}</g>${mark}`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ICON_SIZE}" height="${ICON_SIZE}" viewBox="0 0 ${ICON_SIZE} ${ICON_SIZE}">${body}</svg>`
  const png = await sharp(Buffer.from(svg), { density: 144 })
    .resize(ICON_SIZE, ICON_SIZE)
    .png()
    .toBuffer()
  db.insert(notificationIcons)
    .values({
      projectId: project === null ? null : project.id,
      state,
      version: ICON_VERSION,
      image: png,
    })
    .onConflictDoNothing()
    .run()
  return png
}

function statusSvg(state: NotificationState) {
  const status = statuses[state]
  const elements = status.icon.map((element) => {
    const attributes = Object.entries(element[1])
      .filter((attribute) => attribute[0] !== 'key')
      .map((attribute) => {
        const name = attribute[0].replaceAll(
          /[A-Z]/g,
          (letter) => `-${letter.toLowerCase()}`
        )
        if (attribute[0] === 'strokeWidth') {
          return `${name}="${STATUS_STROKE}"`
        }
        if (attribute[1] === 'currentColor') {
          return `${name}="${status.color}"`
        }
        return `${name}="${attribute[1]}"`
      })
    return `<${element[0]} ${attributes.join(' ')}/>`
  })
  const offset = (ICON_SIZE - STATUS_SIZE) / 2
  return `<svg x="${offset}" y="${offset}" width="${STATUS_SIZE}" height="${STATUS_SIZE}" viewBox="0 0 24 24" fill="none">${elements.join('')}</svg>`
}

async function projectMark(project: Project, color: string) {
  const corner = MARK_CENTER - MARK_SIZE / 2
  const box = `x="${corner}" y="${corner}" width="${MARK_SIZE}" height="${MARK_SIZE}"`
  const logo = projectLogo(project.id)
  const png = logo === null ? null : await tintedLogo(logo, color)
  if (png !== null) {
    return `<clipPath id="logo"><rect ${box} rx="${MARK_RADIUS}"/></clipPath><image ${box} href="data:image/png;base64,${png.toString('base64')}" clip-path="url(#logo)"/>`
  }
  const text = projectInitials(project.name)
  const scale = MARK_SIZE / 16
  return `<rect ${box} rx="${MARK_RADIUS}" fill="${color}" fill-opacity="${FAINT_OPACITY}"/><text x="${corner + 8 * scale}" y="${corner + 10.8 * scale}" text-anchor="middle" fill="${color}" font-family="monospace" font-size="${8.25 * scale}" font-weight="700" textLength="${(text.length === 1 ? 6 : 12) * scale}" lengthAdjust="spacingAndGlyphs">${text}</text>`
}

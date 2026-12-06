import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readdir, rmdir, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type {
  DirectoryListing,
  Project,
  ProjectPatch,
} from '@offsite/core/projects'
import { eq, max } from 'drizzle-orm'
import { broadcast } from '../lib/hub.ts'
import { db } from '../storage/db.ts'
import { projectScores } from '../storage/interactions.ts'
import {
  notificationIcons,
  projects as projectsTable,
} from '../storage/schema.ts'
import { home } from '../storage/storage.ts'
import { findLogo, prepareLogo } from './logos.ts'

export const scratchRoot = path.join(home, 'scratch')

const LOGO_PREFIX = '/api/logo/'

export function projects(): Project[] {
  const scores = projectScores()
  return db
    .select({
      id: projectsTable.id,
      path: projectsTable.path,
      name: projectsTable.name,
      logo: projectsTable.logo,
      pinned: projectsTable.pinned,
      hidden: projectsTable.hidden,
      scratch: projectsTable.scratch,
      worktreeSetup: projectsTable.worktreeSetup,
      startInWorktree: projectsTable.startInWorktree,
    })
    .from(projectsTable)
    .orderBy(projectsTable.position)
    .all()
    .map((project) => ({
      ...project,
      logo: project.logo === null ? null : logoPath(project.id, project.logo),
      score: scores.get(project.id) ?? 0,
    }))
}

export function projectLogo(id: string) {
  const project = db
    .select({ logo: projectsTable.logo })
    .from(projectsTable)
    .where(eq(projectsTable.id, id))
    .get()
  return project === undefined ? null : project.logo
}

export function serveLogo(
  pathname: string,
  request: IncomingMessage,
  response: ServerResponse
) {
  const id = pathname.slice(LOGO_PREFIX.length).split('/')[0]
  const logo = projectLogo(id)
  const data = logo === null ? null : /^data:([^;,]+);base64,(.*)$/s.exec(logo)
  if (logo === null || data === null || logoPath(id, logo) !== pathname) {
    response.statusCode = 404
    response.end('not found')
    return
  }
  response.setHeader('access-control-allow-origin', '*')
  response.setHeader('content-type', data[1])
  response.setHeader('content-security-policy', 'sandbox')
  response.setHeader('x-content-type-options', 'nosniff')
  response.setHeader('cache-control', 'private, max-age=31536000, immutable')
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  response.end(Buffer.from(data[2], 'base64'))
}

function logoPath(id: string, logo: string) {
  const hash = createHash('sha256').update(logo).digest('base64url')
  return `${LOGO_PREFIX}${id}/${hash.slice(0, 22)}`
}

export function projectPath(id: string) {
  const project = db
    .select()
    .from(projectsTable)
    .where(eq(projectsTable.id, id))
    .get()
  if (project === undefined) {
    throw new Error('That project was removed')
  }
  return project.path
}

export async function addProject(input: string) {
  const folder = path.resolve(expandHome(input.trim()))
  if (!(await stat(folder)).isDirectory()) {
    throw new Error(`${folder} is not a folder`)
  }
  db.insert(projectsTable)
    .values({
      id: randomUUID(),
      path: folder,
      name: path.basename(folder) || folder,
      logo: await findLogo(folder),
      position: nextPosition(),
    })
    .onConflictDoNothing({ target: projectsTable.path })
    .run()
  publishProjects()
  const project = projects().find((item) => item.path === folder)
  if (project === undefined) {
    throw new Error(`Could not add ${folder}`)
  }
  return project
}

export async function addScratchProject(text: string) {
  await mkdir(scratchRoot, { recursive: true })
  const words = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .slice(0, 5)
    .join('-')
    .slice(0, 48)
    .replace(/-+$/, '')
  const date = new Date().toLocaleDateString('en-CA')
  while (true) {
    const folder = path.join(
      scratchRoot,
      [date, words, randomBytes(4).toString('hex')].filter(Boolean).join('-')
    )
    try {
      await mkdir(folder)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        continue
      }
      throw error
    }
    const id = randomUUID()
    db.insert(projectsTable)
      .values({ id, path: folder, name: 'Chat', scratch: true })
      .run()
    publishProjects()
    return { id, path: folder }
  }
}

export async function removeScratchProject(id: string, folder: string) {
  db.delete(projectsTable).where(eq(projectsTable.id, id)).run()
  publishProjects()
  try {
    await rmdir(folder)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOTEMPTY') {
      throw error
    }
  }
}

export function findProject(projectId: string) {
  const project = projects().find((item) => item.id === projectId)
  if (project === undefined) {
    throw new Error('That project was removed')
  }
  return project
}

export async function updateProject(id: string, patch: ProjectPatch) {
  if (patch.name !== undefined) {
    const name = patch.name.trim()
    if (name === '') {
      throw new Error('Project name cannot be empty')
    }
    db.update(projectsTable).set({ name }).where(eq(projectsTable.id, id)).run()
  }
  if (patch.logo !== undefined) {
    db.update(projectsTable)
      .set({
        logo: patch.logo === null ? null : await prepareLogo(patch.logo),
      })
      .where(eq(projectsTable.id, id))
      .run()
  }
  if (patch.name !== undefined || patch.logo !== undefined) {
    db.delete(notificationIcons)
      .where(eq(notificationIcons.projectId, id))
      .run()
  }
  if (patch.scratch === false) {
    db.update(projectsTable)
      .set({ scratch: false, position: nextPosition() })
      .where(eq(projectsTable.id, id))
      .run()
  }
  if (patch.worktreeSetup !== undefined) {
    const command = patch.worktreeSetup.trim()
    db.update(projectsTable)
      .set({ worktreeSetup: command === '' ? null : command })
      .where(eq(projectsTable.id, id))
      .run()
  }
  if (patch.pinned !== undefined) {
    db.update(projectsTable)
      .set({ pinned: patch.pinned })
      .where(eq(projectsTable.id, id))
      .run()
  }
  if (patch.hidden !== undefined) {
    db.update(projectsTable)
      .set({ hidden: patch.hidden })
      .where(eq(projectsTable.id, id))
      .run()
  }
  if (patch.startInWorktree !== undefined) {
    db.update(projectsTable)
      .set({ startInWorktree: patch.startInWorktree })
      .where(eq(projectsTable.id, id))
      .run()
  }
  publishProjects()
  return null
}

export function removeProject(id: string) {
  db.delete(projectsTable).where(eq(projectsTable.id, id)).run()
  publishProjects()
}

export async function directories(input: string): Promise<DirectoryListing> {
  const folder = path.resolve(expandHome(input.trim()))
  const entries = await readdir(folder, { withFileTypes: true })
  const parent = path.dirname(folder)
  return {
    path: folder,
    parent: parent === folder ? null : parent,
    directories: entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({
        name: entry.name,
        path: path.join(folder, entry.name),
      }))
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())),
  }
}

export async function createFolder(parent: string, input: string) {
  const name = input.trim()
  if (name === '' || name === '.' || name === '..' || /[/\\]/.test(name)) {
    throw new Error('Enter a folder name without slashes')
  }
  const folder = path.join(path.resolve(expandHome(parent.trim())), name)
  try {
    await mkdir(folder)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`${folder} already exists`, { cause: error })
    }
    throw error
  }
  return folder
}

function nextPosition() {
  const last = db
    .select({ position: max(projectsTable.position) })
    .from(projectsTable)
    .get()
  return last === undefined || last.position === null ? 0 : last.position + 1
}

export function publishProjects() {
  broadcast({ type: 'projects', projects: projects() })
}

function expandHome(input: string) {
  if (input === '~') {
    return os.homedir()
  }
  if (input.startsWith('~/')) {
    return path.join(os.homedir(), input.slice(2))
  }
  return input
}

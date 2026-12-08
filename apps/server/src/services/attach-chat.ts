import type { Session } from '@offsite/core/sessions'
import { eq } from 'drizzle-orm'
import { moveClaudeSession } from '../lib/claude/index.ts'
import { archiveThread, moveThread } from '../lib/codex/index.ts'
import { broadcast } from '../lib/hub.ts'
import { runs } from '../lib/live.ts'
import { moveOpenCode } from '../lib/opencode/index.ts'
import { db } from '../storage/db.ts'
import { sessionSettings } from '../storage/interactions.ts'
import {
  bookmarks,
  interactions,
  sessionOpens,
  sessionPlaces,
  sessionRenames,
  sessions,
  sideQuests,
} from '../storage/schema.ts'
import { readBookmarks } from './bookmarks.ts'
import { moveOutboxPrompt, outboxPrompts } from './outbox.ts'
import { findProject } from './projects.ts'
import { locked } from './runs.ts'
import {
  findSession,
  publishSessions,
  refreshSessions,
  removeSession,
} from './sessions.ts'
import { forgetThread, markChanged, updateThreads } from './threads.ts'
import { unusedWorktree } from './worktree-sessions.ts'

export function attachChat(sessionId: string, projectId: string) {
  return locked(sessionId, async () => {
    const session = await findSession(sessionId)
    if (session === null) {
      throw new Error('offsite cannot find this chat, reload the page')
    }
    const scratch = findProject(session.projectId)
    if (!scratch.scratch) {
      throw new Error('Only a chat without a project can be attached')
    }
    const project = findProject(projectId)
    if (project.scratch) {
      throw new Error('Choose a project to attach this chat to')
    }
    const run = runs.get(sessionId)
    if (run?.running === true) {
      throw new Error('Wait for this turn to finish before attaching the chat')
    }
    if (run !== undefined && run.backgroundTasks > 0) {
      throw new Error(
        'Wait for background tasks to finish before attaching the chat'
      )
    }
    const accountId =
      run?.settings.accountId ?? sessionSettings(sessionId)?.accountId ?? null
    if (run !== undefined) {
      run.stop()
      await run.closed
    }
    const attached = await moveSession(session, project.path, accountId)
    carryOver(sessionId, attached, project.id)
    markChanged(session.provider, attached)
    await updateThreads(session.provider)
    if (session.provider === 'claude') {
      await removeSession(sessionId)
    }
    if (session.provider === 'codex') {
      await archiveThread(sessionId)
      forgetThread('codex', sessionId)
    }
    await unusedWorktree({ projectId: scratch.id, worktreeId: null })
    refreshSessions(session.provider)
    publishSessions()
    return { sessionId: attached }
  })
}

async function moveSession(
  session: Session,
  cwd: string,
  accountId: string | null
) {
  switch (session.provider) {
    case 'claude':
      return moveClaudeSession({
        sessionId: session.id,
        title: session.title,
        cwd,
        accountId,
      })
    case 'codex':
      return moveThread(session.id, cwd)
    case 'opencode':
      await moveOpenCode(session.id, cwd)
      return session.id
  }
}

// Moves what offsite keeps for the chat to the attached chat, so only its
// project changes.
function carryOver(from: string, to: string, projectId: string) {
  db.update(interactions)
    .set({ projectSession: to, project: projectId, projectWorktree: null })
    .where(eq(interactions.projectSession, from))
    .run()
  db.delete(sessionPlaces).where(eq(sessionPlaces.sessionId, from)).run()
  for (const prompt of outboxPrompts()) {
    if (prompt.sessionId === from) {
      moveOutboxPrompt(prompt.id, to, projectId, null)
    }
  }
  if (from === to) {
    return
  }
  for (const table of [sessions, sessionRenames, sessionOpens]) {
    db.update(table)
      .set({ sessionId: to })
      .where(eq(table.sessionId, from))
      .run()
  }
  db.update(sideQuests)
    .set({ sessionId: to })
    .where(eq(sideQuests.sessionId, from))
    .run()
  db.update(bookmarks)
    .set({ sessionId: to })
    .where(eq(bookmarks.sessionId, from))
    .run()
  broadcast({ type: 'bookmarks', bookmarks: readBookmarks() })
}

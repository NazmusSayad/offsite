import { execFile } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
} from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import type { GitRepo } from '@offsite/core/git'
import { generateText, threadSettings } from './generate-text.ts'
import { gh } from './gh.ts'

export const DIFF_LIMIT = 80_000
const UNTRACKED_LIMIT = 100
const NEW_FILE_LIMIT = 256 * 1024
const REPO_DEPTH = 3
const FETCH_TIMEOUT = 60_000
const run = promisify(execFile)

export async function gitRepos(cwd: string) {
  return Promise.all(
    (await projectRepos(cwd)).map(async (repo) => ({
      ...(await gitStatus(path.join(cwd, repo))),
      ...(await lineChanges(path.join(cwd, repo))),
      path: repo,
    }))
  )
}

export async function commit(
  cwd: string,
  message: string,
  andPush: boolean,
  sessionId: string | null
) {
  const text =
    message.trim() === '' ? await commitMessage(cwd, false, sessionId) : message
  await stageAll(cwd)
  await git(cwd, ['commit', '--message', text])
  if (andPush) {
    try {
      await push(cwd)
    } catch (error) {
      throw new Error(
        `Committed, but push failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      )
    }
  }
  return { message: text }
}

export async function push(cwd: string) {
  const status = await gitStatus(cwd)
  if (status.branch === null) {
    throw new Error('Cannot push a detached HEAD')
  }
  try {
    if (status.upstream === null) {
      await git(cwd, ['push', '--set-upstream', 'origin', 'HEAD'])
    } else {
      await git(cwd, ['push'])
    }
  } catch (error) {
    throw gitError(error)
  }
}

export async function sync(cwd: string) {
  if ((await gitStatus(cwd)).upstream === null) {
    await push(cwd)
    return
  }
  try {
    await git(cwd, ['fetch'])
    const status = await gitStatus(cwd)
    if (status.behind > 0 && status.ahead === 0) {
      await git(cwd, ['merge', '--ff-only', '@{upstream}'])
    }
    if (status.behind > 0 && status.ahead > 0) {
      await rebaseOnUpstream(cwd)
    }
  } catch (error) {
    throw gitError(error)
  }
  if ((await gitStatus(cwd)).ahead > 0) {
    await push(cwd)
  }
}

export async function fetchProject(cwd: string) {
  await Promise.all(
    (await projectRepos(cwd)).map(async (repo) => {
      try {
        await run('git', ['fetch'], {
          cwd: path.join(cwd, repo),
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
          timeout: FETCH_TIMEOUT,
        })
      } catch (error) {
        throw gitError(error)
      }
    })
  )
}

export async function listBranches(cwd: string, remote: boolean) {
  return (
    await git(cwd, [
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(if)%(symref)%(then)%(else)%(refname:short)%(end)',
      remote ? 'refs/remotes' : 'refs/heads',
    ])
  ).stdout
    .split('\n')
    .filter(Boolean)
}

export async function switchBranch(
  cwd: string,
  branch: string,
  create: boolean
) {
  await git(cwd, create ? ['switch', '--create', branch] : ['switch', branch])
}

export async function pullRequestBranches(cwd: string) {
  const head = (await gitStatus(cwd)).branch
  if (head === null) {
    throw new Error('Not on a branch')
  }
  const base = (
    await gh(cwd, [
      'repo',
      'view',
      '--json',
      'defaultBranchRef',
      '--jq',
      '.defaultBranchRef.name',
    ])
  ).trim()
  if (base === head) {
    throw new Error(`${head} is the default branch. Create a branch first.`)
  }
  const recent = (
    await git(cwd, [
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(refname:lstrip=3)',
      'refs/remotes/origin',
    ])
  ).stdout
    .split('\n')
    .filter(Boolean)
  const branches = (await git(cwd, ['ls-remote', '--heads', 'origin'])).stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('refs/heads/')[1])
    .filter((branch) => branch !== head)
    .sort((a, b) => recency(a, base, recent) - recency(b, base, recent))
  return { head, base, branches }
}

function recency(branch: string, base: string, recent: string[]) {
  if (branch === base) {
    return -1
  }
  const index = recent.indexOf(branch)
  if (index === -1) {
    return recent.length
  }
  return index
}

export async function commitMessage(
  cwd: string,
  staged: boolean,
  sessionId: string | null
) {
  const diff = (
    staged
      ? (await git(cwd, ['diff', '--cached', '--no-color', '--no-ext-diff']))
          .stdout
      : await repoDiff(cwd)
  ).slice(0, DIFF_LIMIT)
  if (diff === '') {
    throw new Error('There is nothing to commit')
  }
  return generateText('commit-message', threadSettings(sessionId), cwd, {
    link: { sessionId, itemId: null, taskIds: null },
    instructions: 'You write concise git commit messages.',
    prompt: `Write a git commit message for this diff. Reply with only the message: a short summary line, optionally followed by a blank line and a brief body.\n\n${diff}`,
  })
}

export async function projectDiff(cwd: string) {
  const repos = await projectRepos(cwd)
  if (repos.length === 0) {
    throw new Error(`${cwd} is not a git repository and has none inside it`)
  }
  return Promise.all(
    repos.map(async (repo) => ({
      repo,
      patch: await repoDiff(path.join(cwd, repo)),
    }))
  )
}

export function git(cwd: string, args: string[]) {
  return run('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 })
}

export async function projectRepos(cwd: string) {
  const inRepo = await isRepo(cwd)
  return [...(inRepo ? [''] : []), ...childRepos(cwd, '', REPO_DEPTH, inRepo)]
}

export async function stageAll(cwd: string) {
  const nested = (await untrackedFiles(cwd)).filter((file) =>
    file.endsWith('/')
  )
  await git(cwd, [
    'add',
    '--all',
    '--',
    '.',
    ...nested.map((repo) => `:(exclude,literal)${repo}`),
  ])
}

export async function gitStatus(cwd: string) {
  const output = await git(cwd, [
    '--no-optional-locks',
    'status',
    '--porcelain=v2',
    '--branch',
    '--untracked-files=all',
    '--',
    '.',
  ])
  const remotes = await git(cwd, ['remote'])
  const status: Omit<GitRepo, 'path' | 'added' | 'removed'> = {
    branch: null,
    upstream: null,
    remote: remotes.stdout.trim() !== '',
    ahead: 0,
    behind: 0,
    changed: 0,
  }
  for (const line of output.stdout.split('\n').filter(Boolean)) {
    const [marker, key, ...rest] = line.split(' ')
    if (marker === '?' && line.endsWith('/')) {
      continue
    }
    if (marker !== '#') {
      status.changed++
    } else if (key === 'branch.head') {
      status.branch = rest[0] === '(detached)' ? null : rest[0]
    } else if (key === 'branch.upstream') {
      status.upstream = rest[0]
    } else if (key === 'branch.ab') {
      status.ahead = Number(rest[0])
      status.behind = -Number(rest[1])
    }
  }
  return status
}

async function lineChanges(repo: string) {
  let added = 0
  let removed = 0
  let hunk = false
  for (const line of (await repoDiff(repo)).split('\n')) {
    if (line.startsWith('diff --git ')) {
      hunk = false
    } else if (line.startsWith('@@')) {
      hunk = true
    } else if (hunk && line.startsWith('+')) {
      added++
    } else if (hunk && line.startsWith('-')) {
      removed++
    }
  }
  return { added, removed }
}

async function rebaseOnUpstream(cwd: string) {
  try {
    await git(cwd, ['rebase', '@{upstream}'])
  } catch (error) {
    const rebasing = await git(cwd, ['rev-parse', '--git-path', 'rebase-merge'])
    if (existsSync(path.resolve(cwd, rebasing.stdout.trim()))) {
      await git(cwd, ['rebase', '--abort'])
      throw new Error(
        'Your commits conflict with the remote branch, so nothing was pulled or pushed. Resolve it in a terminal.',
        { cause: error }
      )
    }
    throw error
  }
}

export function gitError(error: unknown) {
  const stderr =
    error instanceof Error && 'stderr' in error ? String(error.stderr) : ''
  return new Error(
    (stderr.trim() !== ''
      ? stderr
      : error instanceof Error
        ? error.message
        : String(error)
    )
      .split('\n')
      .filter(
        (line) =>
          line.trim() !== '' &&
          !line.startsWith('hint:') &&
          !line.startsWith('Command failed:')
      )
      .join('\n'),
    { cause: error }
  )
}

async function isRepo(cwd: string) {
  try {
    await git(cwd, ['rev-parse', '--is-inside-work-tree'])
    return true
  } catch {
    return false
  }
}

async function repoDiff(repo: string) {
  const tracked = await git(repo, [
    '--no-optional-locks',
    'diff',
    await diffBase(repo),
    '--no-color',
    '--no-ext-diff',
    '--relative',
    '--src-prefix=a/',
    '--dst-prefix=b/',
  ])
  const added = (await untrackedFiles(repo))
    .filter((file) => !file.endsWith('/'))
    .slice(0, UNTRACKED_LIMIT)
    .map((file) => newFilePatch(repo, file))
  return [tracked.stdout, ...added].join('')
}

async function untrackedFiles(repo: string) {
  const output = await git(repo, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '-z',
  ])
  return output.stdout.split('\0').filter(Boolean)
}

export async function diffBase(repo: string) {
  try {
    await git(repo, ['rev-parse', '--verify', '--quiet', 'HEAD'])
    return 'HEAD'
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 1)) {
      throw error
    }
  }
  const empty = await git(repo, ['hash-object', '-t', 'tree', '/dev/null'])
  return empty.stdout.trim()
}

function childRepos(
  root: string,
  dir: string,
  depth: number,
  inRepo: boolean
): string[] {
  if (depth === 0) {
    return []
  }
  let entries
  try {
    entries = readdirSync(path.join(root, dir), { withFileTypes: true })
  } catch {
    return []
  }
  return entries
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name !== '.git' &&
        entry.name !== 'node_modules'
    )
    .flatMap((entry) => {
      const relative = dir === '' ? entry.name : `${dir}/${entry.name}`
      const marker = path.join(root, relative, '.git')
      if (!existsSync(marker)) {
        return childRepos(root, relative, depth - 1, inRepo)
      }
      if (inRepo && linkedWorktree(marker)) {
        return []
      }
      return [relative, ...childRepos(root, relative, depth - 1, true)]
    })
}

function linkedWorktree(marker: string) {
  return (
    lstatSync(marker).isFile() &&
    readFileSync(marker, 'utf8').includes('/worktrees/')
  )
}

function newFilePatch(cwd: string, file: string) {
  const header = `diff --git a/${file} b/${file}\nnew file\n--- /dev/null\n+++ b/${file}\n`
  const full = path.join(cwd, file)
  const stats = lstatSync(full)
  if (stats.isSymbolicLink()) {
    return `${header}@@ -0,0 +1 @@\n+${readlinkSync(full)}\n`
  }
  if (stats.size > NEW_FILE_LIMIT) {
    return `${header}Binary or large file\n`
  }
  const content = readFileSync(full, 'utf8')
  if (content.includes('\0')) {
    return `${header}Binary or large file\n`
  }
  const lines = content.split('\n')
  if (lines.at(-1) === '') {
    lines.pop()
  }
  return `${header}@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}\n`).join('')}`
}

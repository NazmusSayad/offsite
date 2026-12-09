import os from 'node:os'
import path from 'node:path'
import { NO_PROJECT } from '@offsite/core/projects'
import { git, projectRepos } from '../services/git.ts'
import { linkGithubImage } from '../services/github-images.ts'
import { type Place, placePath } from '../services/project-worktrees.ts'
import {
  currentBranch,
  listPullRequests,
  pullRequestDiff,
  repoOf,
  runPullRequestAction,
  viewPullRequest,
} from '../services/pull-requests.ts'
import { reviewGuide, writeReviewGuide } from '../services/review-guide.ts'
import type { Handlers } from './socket.ts'

export const pullRequestHandlers: Pick<
  Handlers,
  | 'pulls.list'
  | 'pulls.view'
  | 'pulls.diff'
  | 'pulls.image'
  | 'pulls.run'
  | 'pulls.guide'
  | 'pulls.writeGuide'
> = {
  'pulls.list': (params) =>
    listPullRequests(
      placePath(params.projectId, params.worktreeId),
      params.repo,
      params.filter,
      params.after,
      params.fresh
    ),
  'pulls.view': async (params) => {
    const local = await localRepo(params, params.url)
    const results = await Promise.all([
      viewPullRequest(local ?? placeFolder(params), params.url, params.fresh),
      local === null ? null : currentBranch(local),
    ])
    return { ...results[0], local: local !== null, current: results[1] }
  },
  'pulls.diff': async (params) =>
    pullRequestDiff(
      (await localRepo(params, params.url)) ?? placeFolder(params),
      params.url,
      params.head
    ),
  'pulls.image': (params, client) =>
    linkGithubImage(
      placeFolder(params),
      params.url,
      params.repository,
      client.device
    ),
  'pulls.guide': (params) => reviewGuide(params.url),
  'pulls.writeGuide': async (params) =>
    writeReviewGuide(
      (await localRepo(params, params.url)) ?? placeFolder(params),
      params.url,
      params.sessionId
    ),
  'pulls.run': async (params) => {
    const local = await localRepo(params, params.url)
    if (params.action.kind === 'checkout' && local === null) {
      throw new Error(
        'This project has no clone of the repository of this pull request'
      )
    }
    await runPullRequestAction(
      local ?? placeFolder(params),
      params.url,
      params.action
    )
    return null
  },
}

function placeFolder(place: Place) {
  return place.projectId === NO_PROJECT
    ? os.homedir()
    : placePath(place.projectId, place.worktreeId)
}

async function localRepo(place: Place, url: string) {
  if (place.projectId === NO_PROJECT) {
    return null
  }
  const target = repoOf(url)
  const suffixes = [
    `${target.host}/${target.owner}/${target.name}`,
    `${target.host}:${target.owner}/${target.name}`,
  ].map((suffix) => suffix.toLowerCase())
  const root = placePath(place.projectId, place.worktreeId)
  for (const repo of await projectRepos(root)) {
    const cwd = path.join(root, repo)
    const remotes = (await git(cwd, ['remote', '-v'])).stdout
      .split('\n')
      .filter(Boolean)
      .map((line) =>
        line
          .split(/\s+/)[1]
          .toLowerCase()
          .replace(/\/$/, '')
          .replace(/\.git$/, '')
      )
    if (
      remotes.some((remote) =>
        suffixes.some((suffix) => remote.endsWith(suffix))
      )
    ) {
      return cwd
    }
  }
  return null
}

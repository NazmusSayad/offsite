import { findFiles, replaceText, searchText } from '../services/file-search.ts'
import {
  copyProjectEntry,
  importProjectFile,
} from '../services/project-entries.ts'
import { placePath } from '../services/project-worktrees.ts'
import type { Handlers } from './socket.ts'

export const fileHandlers: Pick<
  Handlers,
  | 'files.find'
  | 'files.search'
  | 'files.replace'
  | 'files.copy'
  | 'files.import'
> = {
  'files.find': (params) =>
    findFiles(placePath(params.projectId, params.worktreeId)),
  'files.search': (params) =>
    searchText(placePath(params.projectId, params.worktreeId), params.query),
  'files.replace': (params) =>
    replaceText(
      placePath(params.projectId, params.worktreeId),
      params.query,
      params.replacement,
      params.targets
    ),
  'files.copy': (params) =>
    copyProjectEntry(
      placePath(params.projectId, params.worktreeId),
      params.path,
      params.folder
    ),
  'files.import': (params) => {
    importProjectFile(
      placePath(params.projectId, params.worktreeId),
      params.path,
      Buffer.from(params.data, 'base64')
    )
    return null
  },
}

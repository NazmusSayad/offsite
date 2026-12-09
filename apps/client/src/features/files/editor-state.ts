import type { TextQuery } from '@offsite/core/file-search'
import type { monaco } from '@/features/files/monaco'
import type { Sort, TabSpec } from '@/features/source-control/changes'

type Place = { projectId: string; worktreeId: string | null }

export type SearchSettings = {
  query: TextQuery
  replace: string
  replacing: boolean
  details: boolean
}

export type EditorSettings = {
  view: 'explorer' | 'scm' | 'search'
  sidebar: boolean
  width: number
  tree: boolean
  sort: Sort
  messages: Record<string, string>
  graphHeight: number
  smartCommit: boolean
  preview: boolean
  search: SearchSettings
}

export type EditorState = {
  tabs: {
    spec: TabSpec
    view: monaco.editor.ICodeEditorViewState | null
  }[]
  active: string | null
  expanded: string[]
  recent: string[]
  settings: EditorSettings
}

export function loadEditorState(machine: string, place: Place): EditorState {
  const raw = localStorage.getItem(
    `editorWindow ${machine} ${place.worktreeId ?? place.projectId}`
  )
  const initial: EditorState = {
    tabs: [],
    active: null,
    expanded: [],
    recent: [],
    settings: {
      view: 'explorer',
      sidebar: true,
      width: 300,
      tree: true,
      sort: 'path',
      messages: {},
      graphHeight: 240,
      smartCommit: true,
      preview: false,
      search: {
        query: {
          pattern: '',
          regex: false,
          matchCase: false,
          wholeWord: false,
          include: '',
          exclude: '',
          ignoreFiles: true,
        },
        replace: '',
        replacing: false,
        details: false,
      },
    },
  }
  if (raw === null) {
    return initial
  }
  const saved: EditorState = JSON.parse(raw)
  return {
    ...initial,
    ...saved,
    settings: { ...initial.settings, ...saved.settings },
  }
}

export function saveEditorState(
  machine: string,
  place: Place,
  state: EditorState
) {
  localStorage.setItem(
    `editorWindow ${machine} ${place.worktreeId ?? place.projectId}`,
    JSON.stringify(state)
  )
}

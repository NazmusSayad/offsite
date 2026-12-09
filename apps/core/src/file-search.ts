type Place = { projectId: string; worktreeId: string | null }

export type TextQuery = {
  pattern: string
  regex: boolean
  matchCase: boolean
  wholeWord: boolean
  include: string
  exclude: string
  ignoreFiles: boolean
}

export type TextMatch = {
  line: number
  column: number
  length: number
  before: string
  text: string
  after: string
}

export type TextResults = {
  files: { path: string; matches: TextMatch[] }[]
  limited: boolean
}

export type FileSearchMethods = {
  'files.find': { params: Place; result: string[] }
  'files.search': { params: Place & { query: TextQuery }; result: TextResults }
  'files.replace': {
    params: Place & {
      query: TextQuery
      replacement: string
      targets: { path: string; matches: { line: number; column: number }[] }[]
    }
    result: number
  }
  'files.copy': {
    params: Place & { path: string; folder: string }
    result: string
  }
  'files.import': {
    params: Place & { path: string; data: string }
    result: null
  }
}

export function textRegex(query: TextQuery, flags: string) {
  const source = query.regex
    ? query.pattern
    : query.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(
    query.wholeWord ? `\\b(?:${source})\\b` : source,
    query.matchCase ? flags : `${flags}i`
  )
}

export function replaceMatch(query: TextQuery, matched: string, value: string) {
  return query.regex ? matched.replace(textRegex(query, ''), value) : value
}

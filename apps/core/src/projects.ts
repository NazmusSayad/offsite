export const NO_PROJECT = 'no-project'

export function projectColorIndex(name: string, count: number) {
  let index = 0
  for (const glyph of name.normalize('NFKC').trim().toLowerCase()) {
    index = (index * 31 + (glyph.codePointAt(0) ?? 0)) % count
  }
  return index
}

export function projectInitials(name: string) {
  const words =
    name
      .normalize('NFKC')
      .trim()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  const glyphs = Array.from(words[0] ?? 'P')
  const second =
    glyphs.slice(1).find((glyph) => /\p{N}/u.test(glyph)) ??
    (words.length > 1 ? Array.from(words.at(-1) ?? '')[0] : glyphs.at(-1)) ??
    glyphs[0]
  return Array.from(`${glyphs[0]}${second}`.toUpperCase()).slice(0, 2).join('')
}

export type Project = {
  id: string
  path: string
  name: string
  logo: string | null
  pinned: boolean
  hidden: boolean
  score: number
  scratch: boolean
  worktreeSetup: string | null
  startInWorktree: boolean
}

export type Worktree = {
  id: string
  projectId: string
  path: string
  branch: string | null
}

export type ProjectPatch = {
  name?: string
  logo?: string | null
  pinned?: boolean
  hidden?: boolean
  scratch?: false
  worktreeSetup?: string
  startInWorktree?: boolean
}

export type DirectoryListing = {
  path: string
  parent: string | null
  directories: { name: string; path: string }[]
}

export type FilePreview =
  | { kind: 'text'; size: number; content: string }
  | { kind: 'image'; size: number; mediaType: string; data: string }
  | { kind: 'binary'; size: number }
  | { kind: 'large'; size: number; limit: number }

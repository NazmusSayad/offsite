import { execFile, spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import {
  replaceMatch,
  type TextMatch,
  type TextQuery,
  textRegex,
} from '@offsite/core/file-search'
import { hasCode } from '../storage/storage.ts'
import { resolveProjectFile } from './files.ts'

const FIND_LIMIT = 100_000
const MATCH_LIMIT = 10_000
const TIME_LIMIT = 20_000
const BEFORE_LENGTH = 40
const AFTER_LENGTH = 200

const run = promisify(execFile)

export async function findFiles(cwd: string) {
  const output = await run('rg', ['--files', '--hidden', '--glob', '!.git'], {
    cwd,
    maxBuffer: 64 * 1024 * 1024,
    timeout: TIME_LIMIT,
  }).catch((error: { code?: number | string }) => {
    if (error.code === 1) {
      return { stdout: '' }
    }
    if (error.code === 'ENOENT') {
      throw missingRipgrep()
    }
    throw error
  })
  return output.stdout
    .split('\n')
    .filter(Boolean)
    .slice(0, FIND_LIMIT)
    .map(toProjectPath)
    .sort()
}

export function searchText(cwd: string, query: TextQuery) {
  if (query.pattern === '') {
    return Promise.resolve({ files: [], limited: false })
  }
  return new Promise<{
    files: { path: string; matches: TextMatch[] }[]
    limited: boolean
  }>((resolve, reject) => {
    const child = spawn('rg', [...searchArgs(query), '--', query.pattern], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const files = new Map<string, TextMatch[]>()
    let count = 0
    let limited = false
    let errors = ''
    const timer = setTimeout(() => {
      limited = true
      child.kill()
    }, TIME_LIMIT)
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (limited) {
        return
      }
      const event = JSON.parse(line)
      if (
        event.type !== 'match' ||
        event.data.path.text === undefined ||
        event.data.lines.text === undefined
      ) {
        return
      }
      const file = toProjectPath(event.data.path.text)
      const matches = files.get(file) ?? []
      files.set(file, matches)
      for (const submatch of event.data.submatches) {
        matches.push(
          textMatch(
            event.data.lines.text,
            event.data.line_number,
            submatch.start,
            submatch.end
          )
        )
        count++
      }
      if (count >= MATCH_LIMIT) {
        limited = true
        child.kill()
      }
    })
    child.stderr.on('data', (chunk) => {
      errors += chunk
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(hasCode(error, 'ENOENT') ? missingRipgrep() : error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 2 && files.size === 0 && !limited) {
        const lines = errors.trim().split('\n')
        reject(
          new Error(
            lines.length > 1
              ? `${lines[0]} ${lines.at(-1)?.replace(/^error: /, '')}`
              : lines[0]
          )
        )
        return
      }
      resolve({
        files: [...files]
          .sort((left, right) => left[0].localeCompare(right[0]))
          .map((entry) => ({ path: entry[0], matches: entry[1] })),
        limited,
      })
    })
  })
}

export function replaceText(
  cwd: string,
  query: TextQuery,
  replacement: string,
  targets: { path: string; matches: { line: number; column: number }[] }[]
) {
  let count = 0
  for (const target of targets) {
    const full = resolveProjectFile(cwd, target.path)
    const lines = readFileSync(full, 'utf8').split('\n')
    const matches = target.matches.toSorted(
      (left, right) => left.line - right.line || right.column - left.column
    )
    let changed = false
    for (const match of matches) {
      const line = lines.at(match.line - 1)
      if (line === undefined) {
        continue
      }
      const sticky = textRegex(query, 'y')
      sticky.lastIndex = match.column
      const found = sticky.exec(line)
      if (found === null) {
        continue
      }
      lines[match.line - 1] =
        line.slice(0, match.column) +
        replaceMatch(query, found[0], replacement) +
        line.slice(match.column + found[0].length)
      changed = true
      count++
    }
    if (changed) {
      writeFileSync(full, lines.join('\n'))
    }
  }
  return count
}

function searchArgs(query: TextQuery) {
  const args = ['--json', '--hidden', '--glob', '!.git']
  if (!query.regex) {
    args.push('--fixed-strings')
  }
  if (!query.matchCase) {
    args.push('--ignore-case')
  }
  if (query.wholeWord) {
    args.push('--word-regexp')
  }
  if (query.ignoreFiles) {
    args.push('--glob', '!node_modules')
  }
  if (!query.ignoreFiles) {
    args.push('--no-ignore')
  }
  for (const pattern of globs(query.include)) {
    args.push('--glob', pattern, '--glob', `${pattern}/**`)
  }
  for (const pattern of globs(query.exclude)) {
    args.push('--glob', `!${pattern}`, '--glob', `!${pattern}/**`)
  }
  return args
}

function globs(list: string) {
  return list
    .split(',')
    .map((pattern) => pattern.trim().replace(/^\.\//, '').replace(/\/$/, ''))
    .filter(Boolean)
}

function textMatch(
  text: string,
  line: number,
  start: number,
  end: number
): TextMatch {
  const bytes = Buffer.from(text)
  const content = text.replace(/\r?\n$/, '')
  const column = bytes.subarray(0, start).toString().length
  const matched = bytes.subarray(start, end).toString()
  const before = content.slice(0, column).trimStart()
  const after = content.slice(column + matched.length)
  return {
    line,
    column,
    length: matched.length,
    before:
      before.length > BEFORE_LENGTH
        ? `…${before.slice(-BEFORE_LENGTH)}`
        : before,
    text: matched,
    after: after.slice(0, AFTER_LENGTH),
  }
}

function toProjectPath(file: string) {
  return file.split(path.sep).join('/')
}

function missingRipgrep() {
  return new Error('Search needs ripgrep (rg) installed on this computer')
}

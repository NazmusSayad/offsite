import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { resolveNewProjectPath, resolveProjectEntry } from './files.ts'

export function copyProjectEntry(cwd: string, file: string, folder: string) {
  const source = resolveProjectEntry(cwd, file)
  const name = path.basename(source)
  const extension = lstatSync(source).isDirectory() ? '' : path.extname(name)
  const stem = name.slice(0, name.length - extension.length)
  const prefix = folder === '' ? '' : `${folder}/`
  let target = `${prefix}${name}`
  for (let count = 1; existsSync(path.resolve(cwd, target)); count++) {
    target = `${prefix}${stem} copy${count === 1 ? '' : ` ${count}`}${extension}`
  }
  cpSync(source, resolveNewProjectPath(cwd, target), {
    recursive: true,
    errorOnExist: true,
    force: false,
  })
  return target
}

export function importProjectFile(cwd: string, file: string, data: Buffer) {
  const full = resolveNewProjectPath(cwd, file)
  mkdirSync(path.dirname(full), { recursive: true })
  writeFileSync(full, data, { flag: 'wx' })
}

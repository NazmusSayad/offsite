type Folder = { folders: Map<string, Folder>; files: string[] }

export type Row = { path: string; folder: boolean; depth: number }

export function buildTree(files: string[], folders: string[]) {
  const root: Folder = { folders: new Map(), files: [] }
  function folderAt(parts: string[]) {
    let folder = root
    for (const part of parts) {
      const child = folder.folders.get(part) ?? {
        folders: new Map(),
        files: [],
      }
      folder.folders.set(part, child)
      folder = child
    }
    return folder
  }
  for (const folder of folders) {
    folderAt(folder.split('/'))
  }
  for (const file of files) {
    folderAt(file.split('/').slice(0, -1)).files.push(file)
  }
  return root
}

export function visibleRows(root: Folder, expanded: Set<string>) {
  const rows: Row[] = []
  function add(folder: Folder, parent: string, depth: number) {
    for (const entry of [...folder.folders].sort((left, right) =>
      left[0].localeCompare(right[0])
    )) {
      const path = parent === '' ? entry[0] : `${parent}/${entry[0]}`
      rows.push({ path, folder: true, depth })
      if (expanded.has(path)) {
        add(entry[1], path, depth + 1)
      }
    }
    for (const file of [...folder.files].sort((left, right) =>
      left.localeCompare(right)
    )) {
      rows.push({ path: file, folder: false, depth })
    }
  }
  add(root, '', 0)
  return rows
}

export function outermost(paths: string[]) {
  return paths.filter(
    (path) =>
      !paths.some((other) => other !== path && path.startsWith(`${other}/`))
  )
}

export function withAncestors(expanded: string[], path: string) {
  if (path === '') {
    return expanded
  }
  const parts = path.split('/')
  return [
    ...new Set([
      ...expanded,
      ...parts.map((_, index) => parts.slice(0, index + 1).join('/')),
    ]),
  ]
}

export function isInside(path: string | null, folder: string) {
  return path === folder || path?.startsWith(`${folder}/`) === true
}

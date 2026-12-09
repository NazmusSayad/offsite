import { call } from '@/api/connection'
import { readBase64, UPLOAD_LIMIT } from '@/api/upload'

type Place = { machine: string; projectId: string; worktreeId: string | null }

export function droppedEntries(data: DataTransfer) {
  return [...data.items]
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry() ?? item.getAsFile())
    .filter((entry) => entry !== null)
}

export async function uploadEntries(
  place: Place,
  entries: (FileSystemEntry | File)[],
  folder: string
) {
  for (const entry of entries) {
    const path = childPath(folder, entry.name)
    await (entry instanceof File
      ? uploadFile(place, entry, path)
      : uploadEntry(place, entry, path))
  }
}

async function uploadEntry(place: Place, entry: FileSystemEntry, path: string) {
  if (entry instanceof FileSystemFileEntry) {
    const file = await new Promise<File>((resolve, reject) =>
      entry.file(resolve, reject)
    )
    await uploadFile(place, file, path)
    return
  }
  if (!(entry instanceof FileSystemDirectoryEntry)) {
    throw new Error(`${entry.name} is not a file or folder`)
  }
  await call(place.machine, 'files.create', {
    projectId: place.projectId,
    worktreeId: place.worktreeId,
    path,
    folder: true,
  })
  const reader = entry.createReader()
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject)
    )
    if (batch.length === 0) {
      return
    }
    for (const child of batch) {
      await uploadEntry(place, child, `${path}/${child.name}`)
    }
  }
}

async function uploadFile(place: Place, file: File, path: string) {
  if (file.size > UPLOAD_LIMIT) {
    throw new Error(`${file.name} is larger than 50 MB`)
  }
  await call(place.machine, 'files.import', {
    projectId: place.projectId,
    worktreeId: place.worktreeId,
    path,
    data: await readBase64(file),
  })
}

function childPath(folder: string, name: string) {
  return folder === '' ? name : `${folder}/${name}`
}

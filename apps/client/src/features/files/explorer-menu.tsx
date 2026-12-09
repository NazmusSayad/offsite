import { getFiletypeFromFileName } from '@pierre/diffs'
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from '@/components/ui/context-menu'
import { type Editing, type Entry, parentOf } from '@/features/files/explorer'
import { useCopy } from '@/lib/clipboard'
import { downloadProjectFile } from '@/lib/media'
import { showError } from '@/lib/store'
import { isMac, mod } from '@/lib/utils'

export function ExplorerMenu(props: {
  machine: string
  projectId: string
  worktreeId: string | null
  root: string
  entry: Entry
  selection: Entry[]
  canPaste: boolean
  onPending: (action: () => void) => void
  onPreview: (path: string) => void
  onCreate: (parent: string, folder: boolean) => void
  onEdit: (editing: Editing) => void
  onDelete: (entries: Entry[]) => void
  onClipboard: (paths: string[], cut: boolean) => void
  onPaste: (folder: string) => void
  onUpload: (folder: string) => void
  onFindInFolder: (folder: string) => void
}) {
  const clipboard = useCopy()
  const folder = props.entry.folder
    ? props.entry.path
    : parentOf(props.entry.path)
  const paths = props.selection.map((entry) => entry.path)

  return (
    <>
      {!props.entry.folder &&
        getFiletypeFromFileName(props.entry.path) === 'markdown' && (
          <>
            <ContextMenuItem onSelect={() => props.onPreview(props.entry.path)}>
              Open Preview
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
      <ContextMenuItem
        onSelect={() => props.onPending(() => props.onCreate(folder, false))}
      >
        New File…
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() => props.onPending(() => props.onCreate(folder, true))}
      >
        New Folder…
      </ContextMenuItem>
      {props.entry.folder && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() =>
              props.onPending(() => props.onFindInFolder(props.entry.path))
            }
          >
            Find in Folder…
          </ContextMenuItem>
        </>
      )}
      <ContextMenuSeparator />
      {props.entry.path !== '' && (
        <>
          <ContextMenuItem onSelect={() => props.onClipboard(paths, true)}>
            Cut
            <ContextMenuShortcut>{`${mod}+X`}</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => props.onClipboard(paths, false)}>
            Copy
            <ContextMenuShortcut>{`${mod}+C`}</ContextMenuShortcut>
          </ContextMenuItem>
        </>
      )}
      <ContextMenuItem
        disabled={!props.canPaste}
        onSelect={() => props.onPaste(folder)}
      >
        Paste
        <ContextMenuShortcut>{`${mod}+V`}</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        onSelect={() =>
          void clipboard.copy(
            (props.entry.path === '' ? [''] : paths)
              .map((path) =>
                path === '' ? props.root : `${props.root}/${path}`
              )
              .join('\n')
          )
        }
      >
        Copy Path
      </ContextMenuItem>
      {props.entry.path !== '' && (
        <ContextMenuItem onSelect={() => void clipboard.copy(paths.join('\n'))}>
          Copy Relative Path
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      {props.entry.folder && (
        <ContextMenuItem
          onSelect={() =>
            props.onPending(() => props.onUpload(props.entry.path))
          }
        >
          Upload…
        </ContextMenuItem>
      )}
      {!props.entry.folder && (
        <ContextMenuItem
          onSelect={() =>
            void downloadProjectFile(props, props.entry.path).catch(showError)
          }
        >
          Download
        </ContextMenuItem>
      )}
      {props.entry.path !== '' && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() => {
              props.onPending(() =>
                props.onEdit({
                  kind: 'rename',
                  path: props.entry.path,
                  folder: props.entry.folder,
                })
              )
            }}
          >
            Rename…
            <ContextMenuShortcut>{isMac ? 'Enter' : 'F2'}</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem
            variant="destructive"
            onSelect={() => {
              props.onPending(() => props.onDelete(props.selection))
            }}
          >
            Delete
            <ContextMenuShortcut>
              {isMac ? `${mod}+⌫` : 'Delete'}
            </ContextMenuShortcut>
          </ContextMenuItem>
        </>
      )}
    </>
  )
}

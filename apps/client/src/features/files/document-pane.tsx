import type { Document } from '@/features/files/document'
import { DocumentMedia } from '@/features/files/document-media'
import { DocumentNotice } from '@/features/files/document-notice'
import type { EditorSettings } from '@/features/files/editor-state'
import { MarkdownPreview } from '@/features/files/markdown-preview'
import type { monaco } from '@/features/files/monaco'
import type { useEditorHosts } from '@/features/files/use-editor-hosts'
import type { TabSpec } from '@/features/source-control/changes'
import { cn } from '@/lib/utils'

export function DocumentPane(props: {
  machine: string
  projectId: string
  worktreeId: string | null
  hosts: ReturnType<typeof useEditorHosts>
  tab: { spec: TabSpec; document: Document } | undefined
  original: monaco.editor.ITextModel | null
  modified: monaco.editor.ITextModel | null
  markdown: monaco.editor.ITextModel | null
  previewed: monaco.editor.ITextModel | null
  preview: boolean
  view: EditorSettings['view']
  onOpen: (path: string) => void
}) {
  const tab = props.tab
  const editor = props.hosts.editor
  return (
    <div className="flex min-h-0 flex-1">
      <div
        className={cn(
          'relative min-w-0 flex-1',
          props.markdown !== null && props.preview && 'max-sm:hidden',
          props.previewed !== null && 'hidden'
        )}
      >
        <div
          ref={props.hosts.codeHost}
          className={cn(
            'absolute inset-0',
            (props.modified === null || props.original !== null) && 'hidden'
          )}
        />
        <div
          ref={props.hosts.diffHost}
          className={cn(
            'absolute inset-0',
            (props.modified === null || props.original === null) && 'hidden'
          )}
        />
        {tab !== undefined && (
          <DocumentMedia document={tab.document} path={tab.spec.path} />
        )}
        <DocumentNotice document={tab?.document} view={props.view} />
      </div>
      {props.markdown !== null &&
        props.preview &&
        editor !== null &&
        tab !== undefined && (
          <MarkdownPreview
            machine={props.machine}
            projectId={props.projectId}
            worktreeId={props.worktreeId}
            path={tab.spec.path}
            model={props.markdown}
            editor={editor}
            onOpen={props.onOpen}
          />
        )}
      {props.previewed !== null && tab !== undefined && (
        <MarkdownPreview
          key={tab.spec.id}
          machine={props.machine}
          projectId={props.projectId}
          worktreeId={props.worktreeId}
          path={tab.spec.path}
          model={props.previewed}
          editor={null}
          onOpen={props.onOpen}
        />
      )}
    </div>
  )
}

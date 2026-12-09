import { useEffect, useRef, useState } from 'react'
import type { monaco } from '@/features/files/monaco'
import { useEditorAppearance } from '@/features/files/use-editor-appearance'
import { useStore } from '@/lib/store'

export function useEditorModels(props: {
  editor: monaco.editor.IStandaloneCodeEditor | null
  diff: monaco.editor.IStandaloneDiffEditor | null
  original: monaco.editor.ITextModel | null
  modified: monaco.editor.ITextModel | null
  active: string | null
  editable: boolean
  views: Map<string, monaco.editor.ICodeEditorViewState | null>
}) {
  const editor = props.editor
  const diff = props.diff
  const original = props.original
  const modified = props.modified
  const active = props.active
  const editable = props.editable
  const views = props.views
  const diffPrefs = useStore((state) => state.prefs.diff)
  const shown = useRef<{
    id: string
    editor: monaco.editor.IStandaloneCodeEditor
  } | null>(null)
  const focusing = useRef(true)
  const [reveal, setReveal] = useState<{
    id: string
    range: monaco.IRange
  } | null>(null)

  useEditorAppearance(editor, diff)

  useEffect(() => {
    diff?.updateOptions({
      renderSideBySide: diffPrefs.split,
      diffWordWrap: diffPrefs.wrap ? 'on' : 'off',
      ignoreTrimWhitespace: !diffPrefs.whitespace,
      hideUnchangedRegions: { enabled: diffPrefs.hideUnchanged },
    })
  }, [diff, diffPrefs])

  useEffect(() => {
    if (editor === null || diff === null) {
      return
    }
    if (shown.current !== null) {
      views.set(shown.current.id, shown.current.editor.saveViewState())
    }
    shown.current = null
    editor.setModel(original === null ? modified : null)
    diff.setModel(
      original === null || modified === null ? null : { original, modified }
    )
    if (modified === null || active === null) {
      return
    }
    const target = original === null ? editor : diff.getModifiedEditor()
    target.updateOptions({ readOnly: !editable })
    diff.updateOptions({ readOnly: !editable })
    target.restoreViewState(views.get(active) ?? null)
    if (focusing.current) {
      target.focus()
    }
    focusing.current = true
    shown.current = { id: active, editor: target }
  }, [editor, diff, original, modified, active, editable, views])

  useEffect(() => {
    if (
      reveal === null ||
      reveal.id !== active ||
      modified === null ||
      editor === null ||
      diff === null
    ) {
      return
    }
    const target = original === null ? editor : diff.getModifiedEditor()
    target.setSelection(reveal.range)
    target.revealRangeInCenterIfOutsideViewport(reveal.range)
    target.focus()
    setReveal(null)
  }, [reveal, active, editor, diff, original, modified])

  return {
    shown,
    focusNext: (focus: boolean) => {
      focusing.current = focus
    },
    reveal: (id: string, range: monaco.IRange) => setReveal({ id, range }),
    selectedText: () => {
      const target = shown.current?.editor
      const selection = target?.getSelection()
      if (
        target === undefined ||
        selection === null ||
        selection === undefined
      ) {
        return ''
      }
      return target.getModel()?.getValueInRange(selection) ?? ''
    },
  }
}

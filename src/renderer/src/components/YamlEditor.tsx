import { useEffect, useRef } from 'react'
import { monaco } from '../lib/monaco'
import { useThemeStore } from '../store/theme'

export function YamlEditor({
  value,
  readOnly,
  onEditorReady,
}: {
  value: string
  readOnly: boolean
  onEditorReady?: (editor: monaco.editor.IStandaloneCodeEditor) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const theme = useThemeStore((s) => s.theme)

  // Create the editor once; the value effect below populates the model.
  useEffect(() => {
    if (!containerRef.current) return
    const initialTheme = useThemeStore.getState().theme
    const editor = monaco.editor.create(containerRef.current, {
      value: '',
      language: 'yaml',
      readOnly,
      theme: initialTheme === 'dark' ? 'k8s-dark' : 'k8s-light',
      minimap: { enabled: true },
      folding: true,
      foldingStrategy: 'indentation',
      fontSize: 12,
      tabSize: 2,
      automaticLayout: true,
      scrollBeyondLastLine: false,
      renderLineHighlight: 'line',
      scrollbar: { vertical: 'auto', horizontal: 'auto' },
    })
    editorRef.current = editor
    onEditorReady?.(editor)
    return () => {
      editor.dispose()
      editorRef.current = null
    }
    // biome-ignore lint/correctness/useExhaustiveDependencies: editor is created exactly once
  }, [])

  // Toggle read-only mode (edit mode for applying changes).
  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly })
  }, [readOnly])

  // Update the document when the resource changes (skip if identical).
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    const model = editor.getModel()
    if (model && model.getValue() !== value) model.setValue(value)
  }, [value])

  // Follow the app theme.
  useEffect(() => {
    monaco.editor.setTheme(theme === 'dark' ? 'k8s-dark' : 'k8s-light')
  }, [theme])

  return <div ref={containerRef} className="h-full w-full" data-testid="yaml-editor" />
}

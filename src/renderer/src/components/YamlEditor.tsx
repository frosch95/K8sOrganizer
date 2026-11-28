import { useEffect, useRef } from 'react'
import { monaco } from '../lib/monaco'
import { useThemeStore } from '../store/theme'

export function YamlEditor({ value }: { value: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const theme = useThemeStore((s) => s.theme)

  // Create the editor once.
  useEffect(() => {
    if (!containerRef.current) return
    const editor = monaco.editor.create(containerRef.current, {
      value,
      language: 'yaml',
      readOnly: true,
      theme: theme === 'dark' ? 'k8s-dark' : 'k8s-light',
      minimap: { enabled: true },
      folding: true,
      fontSize: 12,
      tabSize: 2,
      automaticLayout: true,
      scrollBeyondLastLine: false,
      renderLineHighlight: 'line',
      scrollbar: { vertical: 'auto', horizontal: 'auto' },
    })
    editorRef.current = editor
    return () => {
      editor.dispose()
      editorRef.current = null
    }
    // theme is read from the store on creation; changes are handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

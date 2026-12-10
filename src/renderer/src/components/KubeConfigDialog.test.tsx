// @vitest-environment jsdom
import type { KubeConfigFileContent } from '@shared/ipc'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useToastStore } from '../store/toast'
import { KubeConfigDialog } from './KubeConfigDialog'

// Capture every Monaco editor instance so tests can set the YAML value.
const h = vi.hoisted(() => ({ editors: [] as Array<{ value: string; getValue(): string; setValue(v: string): void }> }))

vi.mock('../lib/monaco', () => ({
  monaco: {
    editor: {
      create: (_el: unknown, opts: { value?: string }) => {
        const ed = {
          value: opts.value ?? '',
          getValue() {
            return ed.value
          },
          setValue(v: string) {
            ed.value = v
          },
          updateOptions() {},
          dispose() {},
          getModel() {
            return {
              getValue: () => ed.value,
              setValue: (v: string) => {
                ed.value = v
              },
            }
          },
        }
        h.editors.push(ed)
        return ed
      },
      setTheme: () => {},
    },
  },
}))

const FILES = ['/home/user/.kube/config', '/home/user/.kube/other']

const CONTENT: KubeConfigFileContent = {
  currentContext: 'ctx-a',
  contexts: [
    { name: 'ctx-a', cluster: 'cluster-a', user: 'user-a', namespace: 'default' },
    { name: 'ctx-b', cluster: 'cluster-b', user: 'user-b' },
  ],
  clusters: [
    { name: 'cluster-a', server: 'https://a.example.com' },
    { name: 'cluster-b', server: 'https://b.example.com' },
  ],
  users: [
    { name: 'user-a', token: 'tok-a' },
    { name: 'user-b', username: 'bob' },
  ],
}

let api: {
  listKubeConfigFiles: ReturnType<typeof vi.fn>
  listKubeConfigEntries: ReturnType<typeof vi.fn>
  saveKubeConfigEntry: ReturnType<typeof vi.fn>
  deleteKubeConfigEntry: ReturnType<typeof vi.fn>
  setDefaultKubeContext: ReturnType<typeof vi.fn>
  onKubeConfigChanged: ReturnType<typeof vi.fn>
}

beforeEach(() => {
  api = {
    listKubeConfigFiles: vi.fn().mockResolvedValue(FILES),
    listKubeConfigEntries: vi.fn().mockResolvedValue(CONTENT),
    saveKubeConfigEntry: vi.fn().mockResolvedValue(CONTENT),
    deleteKubeConfigEntry: vi.fn().mockResolvedValue(CONTENT),
    setDefaultKubeContext: vi.fn().mockResolvedValue(CONTENT),
    onKubeConfigChanged: vi.fn().mockReturnValue(() => {}),
  }
  ;(window as unknown as { k8sorganizer: unknown }).k8sorganizer = api
  useToastStore.setState({ toasts: [] })
  h.editors.length = 0
})

function renderDialog() {
  return render(<KubeConfigDialog open onOpenChange={() => {}} activeContext="ctx-a" />)
}

describe('KubeConfigDialog', () => {
  it('renders the three tabs and the contexts of the loaded file with a Default badge on ctx-a', async () => {
    renderDialog()

    expect(await screen.findByRole('tab', { name: 'Contexts' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Clusters' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Users' })).toBeInTheDocument()

    expect(await screen.findByText('ctx-a')).toBeInTheDocument()
    expect(screen.getByText('ctx-b')).toBeInTheDocument()
    expect(screen.getByText('Default')).toBeInTheDocument()
    expect(screen.getByText('default')).toBeInTheDocument()

    expect(api.listKubeConfigFiles).toHaveBeenCalled()
    expect(api.listKubeConfigEntries).toHaveBeenCalledWith(FILES[0])
  })

  it('disables Edit/Delete for the connected context and shows the lock hint', async () => {
    renderDialog()
    const rowA = (await screen.findByText('ctx-a')).closest('tr')
    const rowB = screen.getByText('ctx-b').closest('tr')
    expect(rowA).not.toBeNull()
    expect(rowB).not.toBeNull()

    const lockHint = 'This context is currently connected and cannot be edited or deleted.'
    const editA = within(rowA as HTMLElement).getByRole('button', { name: 'Edit' })
    const deleteA = within(rowA as HTMLElement).getByRole('button', { name: 'Delete' })
    expect(editA).toBeDisabled()
    expect(deleteA).toBeDisabled()
    expect(editA).toHaveAttribute('title', lockHint)
    expect(deleteA).toHaveAttribute('title', lockHint)

    const editB = within(rowB as HTMLElement).getByRole('button', { name: 'Edit' })
    expect(editB).toBeEnabled()
  })

  it('calls setDefaultKubeContext when Set default is clicked on ctx-b', async () => {
    renderDialog()
    const rowB = (await screen.findByText('ctx-b')).closest('tr') as HTMLElement

    await userEvent.click(within(rowB).getByRole('button', { name: 'Set default' }))

    await waitFor(() =>
      expect(api.setDefaultKubeContext).toHaveBeenCalledWith({
        file: FILES[0],
        contextName: 'ctx-b',
      }),
    )
  })

  it('asks for confirmation and calls deleteKubeConfigEntry on confirm', async () => {
    renderDialog()
    const rowB = (await screen.findByText('ctx-b')).closest('tr') as HTMLElement

    await userEvent.click(within(rowB).getByRole('button', { name: 'Delete' }))

    expect(
      await screen.findByText('Delete "ctx-b"? This cannot be undone.'),
    ).toBeInTheDocument()
    const confirmDialog = screen
      .getAllByRole('dialog')
      .find((d) => d.textContent?.includes('cannot be undone')) as HTMLElement
    await userEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete' }))

    await waitFor(() =>
      expect(api.deleteKubeConfigEntry).toHaveBeenCalledWith({
        file: FILES[0],
        kind: 'context',
        name: 'ctx-b',
      }),
    )
  })

  it('saves a new context via saveKubeConfigEntry with kind context and the form values', async () => {
    renderDialog()

    await userEvent.click(await screen.findByRole('button', { name: '+ Add context' }))
    await userEvent.type(screen.getByLabelText('Name'), 'ctx-new')
    await userEvent.selectOptions(screen.getByLabelText('Cluster'), 'cluster-b')
    await userEvent.selectOptions(screen.getByLabelText('User'), 'user-b')
    await userEvent.type(screen.getByLabelText('Namespace'), 'ns1')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(api.saveKubeConfigEntry).toHaveBeenCalledWith({
        file: FILES[0],
        kind: 'context',
        name: undefined,
        context: { name: 'ctx-new', cluster: 'cluster-b', user: 'user-b', namespace: 'ns1' },
      }),
    )
  })

  it('edits a cluster as YAML and saves with kind cluster and the editor value', async () => {
    renderDialog()

    await userEvent.click(await screen.findByRole('tab', { name: 'Clusters' }))
    const row = (await screen.findByText('cluster-a')).closest('tr') as HTMLElement
    await userEvent.click(within(row).getByRole('button', { name: 'Edit' }))

    expect(await screen.findByTestId('kubeconfig-yaml-editor')).toBeInTheDocument()
    const editor = h.editors[h.editors.length - 1]
    editor.setValue('name: cluster-a\nserver: https://changed.example.com\n')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(api.saveKubeConfigEntry).toHaveBeenCalledWith({
        file: FILES[0],
        kind: 'cluster',
        name: 'cluster-a',
        yaml: 'name: cluster-a\nserver: https://changed.example.com\n',
      }),
    )
  })

  it('pushes an error toast when saving fails', async () => {
    api.saveKubeConfigEntry.mockRejectedValueOnce(new Error('boom'))
    renderDialog()

    await userEvent.click(await screen.findByRole('button', { name: '+ Add context' }))
    await userEvent.type(screen.getByLabelText('Name'), 'ctx-x')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() =>
      expect(
        useToastStore.getState().toasts.some((t) => t.variant === 'error' && t.message === 'boom'),
      ).toBe(true),
    )
  })
})

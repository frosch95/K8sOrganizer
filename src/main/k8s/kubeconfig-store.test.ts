import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KubeConfigStore } from './kubeconfig-store'

const KUBECONFIG_YAML = `apiVersion: v1
kind: Config
current-context: ctx-a
clusters:
  - name: cluster-a
    cluster:
      server: https://a.example:6443
  - name: cluster-b
    cluster:
      server: https://b.example:6443
users:
  - name: user-a
    user:
      token: token-a
  - name: user-b
    user:
      token: token-b
contexts:
  - name: ctx-a
    context:
      cluster: cluster-a
      user: user-a
      namespace: ns-a
  - name: ctx-b
    context:
      cluster: cluster-b
      user: user-b
`

describe('KubeConfigStore', () => {
  let dir: string
  let file: string
  const store = new KubeConfigStore()

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'kubeconfig-store-'))
    file = join(dir, 'config')
    writeFileSync(file, KUBECONFIG_YAML, 'utf8')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  })

  describe('listFiles', () => {
    it('splits $KUBECONFIG on the path delimiter', () => {
      vi.stubEnv('KUBECONFIG', ['/a/config', '/b/config'].join(delimiter))
      expect(store.listFiles()).toEqual(['/a/config', '/b/config'])
    })

    it('falls back to ~/.kube/config when $KUBECONFIG is empty', () => {
      vi.stubEnv('KUBECONFIG', '')
      expect(store.listFiles()).toEqual([join(homedir(), '.kube', 'config')])
    })
  })

  describe('readFile', () => {
    it('returns current context, contexts, clusters and users', () => {
      const content = store.readFile(file)
      expect(content.currentContext).toBe('ctx-a')
      expect(content.contexts).toEqual([
        { name: 'ctx-a', cluster: 'cluster-a', user: 'user-a', namespace: 'ns-a' },
        { name: 'ctx-b', cluster: 'cluster-b', user: 'user-b', namespace: undefined },
      ])
      expect(content.clusters).toHaveLength(2)
      expect(content.clusters.map((c) => c.name)).toEqual(['cluster-a', 'cluster-b'])
      expect(content.clusters[0]).toMatchObject({
        name: 'cluster-a',
        server: 'https://a.example:6443',
      })
      expect(content.users).toHaveLength(2)
      expect(content.users.map((u) => u.name)).toEqual(['user-a', 'user-b'])
    })

    it('throws /not found/ for a missing file', () => {
      expect(() => store.readFile(join(dir, 'missing'))).toThrow(/not found/)
    })
  })

  describe('saveEntry', () => {
    it('adds a new context and persists it to disk', () => {
      const result = store.saveEntry({
        file,
        kind: 'context',
        context: { name: 'ctx-c', cluster: 'cluster-a', user: 'user-b', namespace: 'ns-c' },
      })
      expect(result.contexts).toHaveLength(3)
      expect(result.contexts.map((c) => c.name)).toContain('ctx-c')
      const raw = readFileSync(file, 'utf8')
      expect(raw).toContain('ctx-c')
      // The file must be written as YAML, not JSON (exportConfig returns JSON).
      expect(raw).toContain('current-context: ctx-a')
      expect(raw).not.toContain('"current-context"')
      expect(store.readFile(file).contexts).toHaveLength(3)
    })

    it('replaces an existing context when name is given', () => {
      const result = store.saveEntry({
        file,
        kind: 'context',
        name: 'ctx-a',
        context: { name: 'ctx-a', cluster: 'cluster-a', user: 'user-a', namespace: 'changed-ns' },
      })
      expect(result.contexts).toHaveLength(2)
      const ctxA = result.contexts.find((c) => c.name === 'ctx-a')
      expect(ctxA?.namespace).toBe('changed-ns')
      expect(store.readFile(file).contexts).toHaveLength(2)
    })

    it('rejects a context referencing a non-existent cluster or user', () => {
      expect(() =>
        store.saveEntry({
          file,
          kind: 'context',
          context: { name: 'ctx-x', cluster: 'no-such-cluster', user: 'user-a' },
        }),
      ).toThrow(/not found/i)
      expect(() =>
        store.saveEntry({
          file,
          kind: 'context',
          context: { name: 'ctx-x', cluster: 'cluster-a', user: 'no-such-user' },
        }),
      ).toThrow(/not found/i)
    })

    it('adds a cluster from a YAML mapping', () => {
      const result = store.saveEntry({
        file,
        kind: 'cluster',
        yaml: 'name: cluster-c\nserver: https://c.example:6443\n',
      })
      expect(result.clusters.map((c) => c.name)).toEqual(['cluster-a', 'cluster-b', 'cluster-c'])
      expect(readFileSync(file, 'utf8')).toContain('cluster-c')
      expect(store.readFile(file).clusters).toHaveLength(3)
    })

    it('replaces a cluster when name is given', () => {
      const result = store.saveEntry({
        file,
        kind: 'cluster',
        name: 'cluster-a',
        yaml: 'name: cluster-a\nserver: https://new.example:6443\n',
      })
      expect(result.clusters).toHaveLength(2)
      expect(result.clusters.find((c) => c.name === 'cluster-a')).toMatchObject({
        server: 'https://new.example:6443',
      })
    })

    it('throws /Invalid YAML/ for unparseable YAML', () => {
      expect(() =>
        store.saveEntry({ file, kind: 'cluster', yaml: 'name: [unclosed\n  bad: : :' }),
      ).toThrow(/Invalid YAML/)
    })

    it('throws /"name"/ when the YAML mapping has no name', () => {
      expect(() => store.saveEntry({ file, kind: 'user', yaml: 'token: abc\n' })).toThrow(/"name"/)
    })
  })

  describe('deleteEntry', () => {
    it('removes a context', () => {
      const result = store.deleteEntry(file, 'context', 'ctx-b')
      expect(result.contexts.map((c) => c.name)).toEqual(['ctx-a'])
      expect(store.readFile(file).contexts).toHaveLength(1)
    })

    it('clears currentContext when the current context is deleted', () => {
      const result = store.deleteEntry(file, 'context', 'ctx-a')
      expect(result.currentContext).toBe('')
      expect(store.readFile(file).currentContext).toBe('')
    })

    it('throws /not found/ when deleting a missing entry', () => {
      expect(() => store.deleteEntry(file, 'context', 'nope')).toThrow(/not found/)
      expect(() => store.deleteEntry(file, 'cluster', 'nope')).toThrow(/not found/)
    })

    it('refuses to delete a cluster or user still referenced by a context', () => {
      expect(() => store.deleteEntry(file, 'cluster', 'cluster-a')).toThrow(/referenced/)
      expect(() => store.deleteEntry(file, 'user', 'user-a')).toThrow(/referenced/)
    })

    it('deletes an unreferenced cluster and user', () => {
      store.saveEntry({
        file,
        kind: 'cluster',
        yaml: 'name: cluster-c\nserver: https://c.example:6443\n',
      })
      store.saveEntry({ file, kind: 'user', yaml: 'name: user-c\ntoken: token-c\n' })
      const afterCluster = store.deleteEntry(file, 'cluster', 'cluster-c')
      expect(afterCluster.clusters.map((c) => c.name)).toEqual(['cluster-a', 'cluster-b'])
      const afterUser = store.deleteEntry(file, 'user', 'user-c')
      expect(afterUser.users.map((u) => u.name)).toEqual(['user-a', 'user-b'])
      expect(store.readFile(file).clusters).toHaveLength(2)
    })
  })

  describe('setDefault', () => {
    it('sets the current context and persists it', () => {
      const result = store.setDefault(file, 'ctx-b')
      expect(result.currentContext).toBe('ctx-b')
      expect(store.readFile(file).currentContext).toBe('ctx-b')
      // The file must be written as YAML, not JSON (exportConfig returns JSON).
      const raw = readFileSync(file, 'utf8')
      expect(raw).toContain('current-context: ctx-b')
      expect(raw).not.toContain('"current-context"')
    })

    it('throws for an unknown context', () => {
      expect(() => store.setDefault(file, 'nope')).toThrow(/not found/)
    })
  })
})

import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { KubeConfig } from '@kubernetes/client-node'
import type {
  KubeConfigEntryKind,
  KubeConfigFileContent,
  KubeConfigNamedEntry,
  SaveKubeConfigEntryArgs,
} from '@shared/ipc'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'

interface KubeConfigLists {
  clusters: KubeConfigNamedEntry[]
  users: KubeConfigNamedEntry[]
  contexts: KubeConfigFileContent['contexts']
  currentContext: string
}

/**
 * Main-process store for reading and editing kubeconfig files.
 * The renderer never touches the filesystem; all edits go through here.
 */
export class KubeConfigStore {
  /** Files from $KUBECONFIG (split on the path delimiter), or the default ~/.kube/config. */
  listFiles(): string[] {
    const env = process.env.KUBECONFIG
    if (env) return env.split(delimiter).filter(Boolean)
    return [join(homedir(), '.kube', 'config')]
  }

  readFile(file: string): KubeConfigFileContent {
    const kc = this.load(file)
    return {
      currentContext: kc.getCurrentContext(),
      contexts: kc
        .getContexts()
        .map((c) => ({ name: c.name, cluster: c.cluster, user: c.user, namespace: c.namespace })),
      clusters: kc.getClusters().map((c) => ({ ...c })),
      users: kc.getUsers().map((u) => ({ ...u })),
    }
  }

  /** Upsert one entry (context, cluster or user) and persist the file atomically. */
  saveEntry(args: SaveKubeConfigEntryArgs): KubeConfigFileContent {
    const kc = this.load(args.file)
    const lists: KubeConfigLists = {
      clusters: kc.getClusters().map((c) => ({ ...c })),
      users: kc.getUsers().map((u) => ({ ...u })),
      contexts: kc
        .getContexts()
        .map((c) => ({ name: c.name, cluster: c.cluster, user: c.user, namespace: c.namespace })),
      currentContext: kc.getCurrentContext(),
    }

    if (args.kind === 'context') {
      const context = args.context
      if (!context?.name || !context.cluster || !context.user) {
        throw new Error('A context entry requires name, cluster and user')
      }
      if (!lists.clusters.some((c) => c.name === context.cluster)) {
        throw new Error(`Cluster not found: ${context.cluster}`)
      }
      if (!lists.users.some((u) => u.name === context.user)) {
        throw new Error(`User not found: ${context.user}`)
      }
      const name = args.name ?? context.name
      const entry = { ...context }
      const index = lists.contexts.findIndex((c) => c.name === name)
      if (index >= 0) lists.contexts[index] = entry
      else lists.contexts.push(entry)
    } else {
      const entry = parseNamedEntry(args.yaml)
      const name = args.name ?? entry.name
      const list = args.kind === 'cluster' ? lists.clusters : lists.users
      const index = list.findIndex((e) => e.name === name)
      if (index >= 0) list[index] = entry
      else list.push(entry)
    }

    this.persist(args.file, lists)
    return this.readFile(args.file)
  }

  deleteEntry(file: string, kind: KubeConfigEntryKind, name: string): KubeConfigFileContent {
    const kc = this.load(file)
    const lists: KubeConfigLists = {
      clusters: kc.getClusters().map((c) => ({ ...c })),
      users: kc.getUsers().map((u) => ({ ...u })),
      contexts: kc
        .getContexts()
        .map((c) => ({ name: c.name, cluster: c.cluster, user: c.user, namespace: c.namespace })),
      currentContext: kc.getCurrentContext(),
    }

    if (kind === 'context') {
      const index = lists.contexts.findIndex((c) => c.name === name)
      if (index < 0) throw new Error(`Context not found: ${name}`)
      lists.contexts.splice(index, 1)
      if (lists.currentContext === name) lists.currentContext = ''
    } else {
      const list = kind === 'cluster' ? lists.clusters : lists.users
      const index = list.findIndex((e) => e.name === name)
      if (index < 0) throw new Error(`${kind} not found: ${name}`)
      const referenced = lists.contexts.some((c) =>
        kind === 'cluster' ? c.cluster === name : c.user === name,
      )
      if (referenced) throw new Error(`${kind} ${name} is still referenced by a context`)
      list.splice(index, 1)
    }

    this.persist(file, lists)
    return this.readFile(file)
  }

  setDefault(file: string, contextName: string): KubeConfigFileContent {
    const kc = this.load(file)
    if (!kc.getContexts().some((c) => c.name === contextName)) {
      throw new Error(`Context not found: ${contextName}`)
    }
    this.persist(file, {
      clusters: kc.getClusters().map((c) => ({ ...c })),
      users: kc.getUsers().map((u) => ({ ...u })),
      contexts: kc
        .getContexts()
        .map((c) => ({ name: c.name, cluster: c.cluster, user: c.user, namespace: c.namespace })),
      currentContext: contextName,
    })
    return this.readFile(file)
  }

  private load(file: string): KubeConfig {
    if (!existsSync(file)) throw new Error(`Kubeconfig file not found: ${file}`)
    const kc = new KubeConfig()
    kc.loadFromFile(file)
    return kc
  }

  /** Write through a temp file then rename, so a crash never leaves a half-written config. */
  private persist(file: string, lists: KubeConfigLists): void {
    const kc = new KubeConfig()
    kc.loadFromOptions(lists)
    const tmp = `${file}.tmp-${process.pid}`
    // exportConfig() returns JSON in client-node v2; re-serialize as real YAML.
    const configObj = JSON.parse(kc.exportConfig()) as Record<string, unknown>
    writeFileSync(tmp, stringifyYaml(configObj), 'utf8')
    renameSync(tmp, file)
  }
}

/** Parse a single-entry YAML document and require a string `name` field. */
function parseNamedEntry(yamlText: string | undefined): KubeConfigNamedEntry {
  if (!yamlText) throw new Error('A yaml document is required for cluster/user entries')
  let parsed: unknown
  try {
    parsed = parseYaml(yamlText)
  } catch (error) {
    throw new Error(`Invalid YAML: ${(error as Error).message}`)
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) ||
    typeof (parsed as Record<string, unknown>).name !== 'string'
  ) {
    throw new Error('YAML must be a mapping with a string "name" field')
  }
  return parsed as KubeConfigNamedEntry
}

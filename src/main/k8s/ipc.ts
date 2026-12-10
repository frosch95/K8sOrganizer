import type {
  ExecArgs,
  HelmInstallArgs,
  KubeConfigChangedPayload,
  KubeConfigEntryKind,
  LogsArgs,
  PortForwardArgs,
  ResourcePatch,
  ResourceQuery,
  ResourceRef,
  SaveKubeConfigEntryArgs,
} from '@shared/ipc'
import { IpcChannel, IpcEvent } from '@shared/ipc'
import { type BrowserWindow, ipcMain } from 'electron'
import { AnalysisRunner } from './analysis/runner'
import { AnalysisRunStore } from './analysis/store'
import { toReadableError } from './api-error'
import type { K8sClientManager } from './client'
import { KubeConfigStore } from './kubeconfig-store'
import { sendToWindow } from './safe-send'

/** Edit/delete of the currently connected context is refused. */
function assertNotConnectedContext(
  manager: K8sClientManager,
  kind: KubeConfigEntryKind,
  affectedName: string | undefined,
): void {
  if (kind === 'context' && affectedName && manager.getConnection()?.contextName === affectedName) {
    throw new Error(`Context "${affectedName}" is currently connected — disconnect first`)
  }
}

/**
 * Registers all k8s IPC handlers. The renderer never touches Node APIs
 * directly; everything goes through these typed channels.
 *
 * `analysisStorePath` is where the persisted analysis runs live (userData
 * in production); injected so tests can point it at a temp file.
 */
export function registerK8sIpc(
  manager: K8sClientManager,
  getWindow: () => BrowserWindow | null,
  analysisStorePath: string,
): void {
  const send = (channel: string, payload: unknown) => {
    sendToWindow(getWindow(), channel, payload)
  }

  /** ipcMain.handle, but API errors reach the renderer as short, readable messages. */
  const handle = (channel: string, listener: Parameters<typeof ipcMain.handle>[1]) => {
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        return await listener(event, ...args)
      } catch (err) {
        throw toReadableError(err)
      }
    })
  }

  const kubeConfigStore = new KubeConfigStore()

  manager.onConnection((info) => send(IpcEvent.ConnectionChanged, info))
  manager.onPortForwards((forwards) => send(IpcEvent.PortForwardsChanged, forwards))

  handle(IpcChannel.ListContexts, () => {
    manager.loadKubeConfig()
    return manager.listContexts()
  })

  handle(IpcChannel.Connect, (_e, contextName: string) => manager.connect(contextName))

  handle(IpcChannel.Disconnect, () => {
    manager.disconnect()
    return null
  })

  handle(IpcChannel.GetConnection, () => manager.getConnection())

  handle(IpcChannel.ListKubeConfigFiles, () => kubeConfigStore.listFiles())

  handle(IpcChannel.ListKubeConfigEntries, (_e, file: string) => kubeConfigStore.readFile(file))

  handle(IpcChannel.SaveKubeConfigEntry, (_e, args: SaveKubeConfigEntryArgs) => {
    assertNotConnectedContext(manager, args.kind, args.name ?? args.context?.name)
    const content = kubeConfigStore.saveEntry(args)
    manager.loadKubeConfig()
    send(IpcEvent.KubeConfigChanged, {
      file: args.file,
      content,
    } satisfies KubeConfigChangedPayload)
    return content
  })

  handle(
    IpcChannel.DeleteKubeConfigEntry,
    (_e, args: { file: string; kind: KubeConfigEntryKind; name: string }) => {
      assertNotConnectedContext(manager, args.kind, args.name)
      const content = kubeConfigStore.deleteEntry(args.file, args.kind, args.name)
      manager.loadKubeConfig()
      send(IpcEvent.KubeConfigChanged, {
        file: args.file,
        content,
      } satisfies KubeConfigChangedPayload)
      return content
    },
  )

  handle(IpcChannel.SetDefaultKubeContext, (_e, args: { file: string; contextName: string }) => {
    const content = kubeConfigStore.setDefault(args.file, args.contextName)
    manager.loadKubeConfig()
    send(IpcEvent.KubeConfigChanged, {
      file: args.file,
      content,
    } satisfies KubeConfigChangedPayload)
    return content
  })

  handle(IpcChannel.ListNamespaces, () => manager.listNamespaces())

  handle(IpcChannel.ListNamespaceContents, (_e, namespace: string) =>
    manager.countNamespaceContents(namespace),
  )

  handle(IpcChannel.ListNamespaceStats, () => manager.listNamespaceStats())

  handle(IpcChannel.ListResources, (_e, query: ResourceQuery) => manager.listResources(query))

  handle(IpcChannel.ListCrds, () => manager.listCrdsForNavigation())

  handle(IpcChannel.GetResource, (_e, ref: ResourceRef) => manager.getResource(ref))

  handle(IpcChannel.ListEvents, (_e, ref: ResourceRef) => manager.listEvents(ref))

  handle(IpcChannel.DeleteResource, async (_e, ref: ResourceRef) => {
    await manager.deleteResource(ref)
    return null
  })

  handle(IpcChannel.PatchResource, async (_e, args: ResourcePatch) => {
    await manager.patchResource(args)
    return null
  })

  handle(IpcChannel.EvictPod, async (_e, args: { namespace: string; name: string }) => {
    await manager.evictPod(args.namespace, args.name)
    return null
  })

  handle(IpcChannel.ApplyYaml, (_e, yaml: string) => manager.applyYaml(yaml))

  handle(IpcChannel.CreateYaml, (_e, yaml: string) => manager.createYaml(yaml))

  handle(IpcChannel.GetLogs, async (_e, args: LogsArgs) => {
    await manager.startLogs(
      args,
      (data) =>
        send(IpcEvent.LogsChunk, {
          streamId: args.streamId,
          pod: args.pod,
          namespace: args.namespace,
          container: args.container,
          data,
        }),
      () => send(IpcEvent.LogsEnded, { streamId: args.streamId }),
    )
    return null
  })

  handle(IpcChannel.StopLogs, (_e, streamId: string) => {
    manager.stopLogs(streamId)
    return null
  })

  // Exec: WebSocket-based terminal session into a container.
  handle(IpcChannel.ExecStart, async (_e, args: ExecArgs) => {
    await manager.startExec(
      args,
      (data, channel) =>
        send(IpcEvent.ExecData, {
          streamId: args.streamId,
          data: Buffer.from(data).toString('base64'),
          channel,
        }),
      (exitCode, error) => send(IpcEvent.ExecEnded, { streamId: args.streamId, exitCode, error }),
    )
    return null
  })

  handle(IpcChannel.ExecStop, (_e, streamId: string) => {
    manager.stopExec(streamId)
    return null
  })

  handle(IpcChannel.ExecInput, (_e, args: { streamId: string; data: string }) => {
    manager.writeExec(args.streamId, Buffer.from(args.data, 'base64'))
    return null
  })

  handle(IpcChannel.ExecResize, (_e, args: { streamId: string; cols: number; rows: number }) => {
    manager.resizeExec(args.streamId, args.cols, args.rows)
    return null
  })

  // Port-forward: tunnel a local port to a container port via WebSocket.
  handle(IpcChannel.PortForwardStart, (_e, args: PortForwardArgs) => {
    manager.startPortForward(args, (status, localPort, error) =>
      send(IpcEvent.PortForwardStatus, {
        streamId: args.streamId,
        status,
        localPort,
        error,
      }),
    )
    return null
  })

  handle(IpcChannel.PortForwardList, () => manager.listPortForwards())

  handle(IpcChannel.PortForwardStop, (_e, streamId: string) => {
    manager.stopPortForward(streamId)
    return null
  })

  // Helm releases: read-only via the API, mutations via the helm CLI.
  handle(IpcChannel.ListHelmReleases, (_e, namespace?: string) =>
    manager.helmManager().listReleases(namespace),
  )
  handle(IpcChannel.HelmReleaseDetail, (_e, args: { name: string; namespace: string }) =>
    manager.helmManager().releaseDetail(args.name, args.namespace),
  )
  handle(IpcChannel.HelmInstall, (_e, args: HelmInstallArgs) => manager.helmManager().install(args))
  handle(IpcChannel.HelmUpgrade, (_e, args: HelmInstallArgs) => manager.helmManager().upgrade(args))
  handle(IpcChannel.HelmUninstall, (_e, args: { name: string; namespace: string }) =>
    manager.helmManager().uninstall(args.name, args.namespace),
  )

  // Resource watches push snapshots to the renderer.
  ipcMain.on(IpcChannel.WatchStart, (_e, query: ResourceQuery) => {
    manager.startWatch(query, (payload) => send(IpcEvent.ResourcesChanged, payload))
  })
  ipcMain.on(IpcChannel.WatchStop, () => manager.stopAllWatches())

  // Helm release watch pushes the release list on owner=helm secret changes.
  ipcMain.on(IpcChannel.HelmWatchStart, () => {
    manager.helmManager().startWatch((releases) => send(IpcEvent.HelmReleasesChanged, releases))
  })
  ipcMain.on(IpcChannel.HelmWatchStop, () => manager.helmManager().stopWatch())

  // Cluster analysis: runs only on explicit request, results persist in the
  // run store (userData) per kubeconfig context, so the history survives
  // restarts and can be browsed and pruned from the analysis page.
  const analysisStore = new AnalysisRunStore(analysisStorePath)
  const analysisRunner = new AnalysisRunner(manager, analysisStore)
  const analysisContext = () => manager.getConnection()?.contextName ?? ''

  handle(IpcChannel.RunAnalysis, () => analysisRunner.run())
  handle(IpcChannel.ListAnalysisRuns, () => analysisStore.list(analysisContext()))
  handle(IpcChannel.GetAnalysisRun, (_e, id: string) => analysisStore.get(analysisContext(), id))
  handle(IpcChannel.DeleteAnalysisRun, (_e, id: string) => {
    analysisStore.delete(analysisContext(), id)
    return null
  })
}

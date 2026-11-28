import type { HelmInstallArgs, ResourceQuery, ResourceRef } from '@shared/ipc'
import { IpcChannel, IpcEvent } from '@shared/ipc'
import { type BrowserWindow, ipcMain } from 'electron'
import type { K8sClientManager } from './client'
import { sendToWindow } from './safe-send'

/**
 * Registers all k8s IPC handlers. The renderer never touches Node APIs
 * directly; everything goes through these typed channels.
 */
export function registerK8sIpc(
  manager: K8sClientManager,
  getWindow: () => BrowserWindow | null,
): void {
  const send = (channel: string, payload: unknown) => {
    sendToWindow(getWindow(), channel, payload)
  }

  manager.onConnection((info) => send(IpcEvent.ConnectionChanged, info))

  ipcMain.handle(IpcChannel.ListContexts, () => {
    manager.loadKubeConfig()
    return manager.listContexts()
  })

  ipcMain.handle(IpcChannel.Connect, (_e, contextName: string) => manager.connect(contextName))

  ipcMain.handle(IpcChannel.Disconnect, () => {
    manager.disconnect()
    return null
  })

  ipcMain.handle(IpcChannel.GetConnection, () => manager.getConnection())

  ipcMain.handle(IpcChannel.ListNamespaces, () => manager.listNamespaces())

  ipcMain.handle(IpcChannel.ListResources, (_e, query: ResourceQuery) =>
    manager.listResources(query),
  )

  ipcMain.handle(IpcChannel.GetResource, (_e, ref: ResourceRef) => manager.getResource(ref))

  ipcMain.handle(IpcChannel.ListEvents, (_e, ref: ResourceRef) => manager.listEvents(ref))

  ipcMain.handle(IpcChannel.DeleteResource, async (_e, ref: ResourceRef) => {
    await manager.deleteResource(ref)
    return null
  })

  ipcMain.handle(IpcChannel.ApplyYaml, (_e, yaml: string) => manager.applyYaml(yaml))

  ipcMain.handle(IpcChannel.CreateYaml, (_e, yaml: string) => manager.createYaml(yaml))

  ipcMain.handle(
    IpcChannel.GetLogs,
    async (_e, args: { pod: string; namespace: string; container?: string; streamId: string }) => {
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
    },
  )

  ipcMain.handle(IpcChannel.StopLogs, (_e, streamId: string) => {
    manager.stopLogs(streamId)
    return null
  })

  // Helm releases: read-only via the API, mutations via the helm CLI.
  ipcMain.handle(IpcChannel.ListHelmReleases, (_e, namespace?: string) =>
    manager.helmManager().listReleases(namespace),
  )
  ipcMain.handle(IpcChannel.HelmReleaseDetail, (_e, args: { name: string; namespace: string }) =>
    manager.helmManager().releaseDetail(args.name, args.namespace),
  )
  ipcMain.handle(IpcChannel.HelmInstall, (_e, args: HelmInstallArgs) =>
    manager.helmManager().install(args),
  )
  ipcMain.handle(IpcChannel.HelmUpgrade, (_e, args: HelmInstallArgs) =>
    manager.helmManager().upgrade(args),
  )
  ipcMain.handle(IpcChannel.HelmUninstall, (_e, args: { name: string; namespace: string }) =>
    manager.helmManager().uninstall(args.name, args.namespace),
  )

  // Resource watches push snapshots to the renderer.
  ipcMain.on('k8s:watch:start', (_e, query: ResourceQuery) => {
    manager.startWatch(query, (payload) => send(IpcEvent.ResourcesChanged, payload))
  })
  ipcMain.on('k8s:watch:stop', () => manager.stopAllWatches())

  // Helm release watch pushes the release list on owner=helm secret changes.
  ipcMain.on('k8s:helm-watch:start', () => {
    manager.helmManager().startWatch((releases) => send(IpcEvent.HelmReleasesChanged, releases))
  })
  ipcMain.on('k8s:helm-watch:stop', () => manager.helmManager().stopWatch())
}

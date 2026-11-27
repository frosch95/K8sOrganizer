import type { ResourceQuery, ResourceRef } from '@shared/ipc'
import { IpcChannel, IpcEvent } from '@shared/ipc'
import { type BrowserWindow, ipcMain } from 'electron'
import type { K8sClientManager } from './client'

/**
 * Registers all k8s IPC handlers. The renderer never touches Node APIs
 * directly; everything goes through these typed channels.
 */
export function registerK8sIpc(
  manager: K8sClientManager,
  getWindow: () => BrowserWindow | null,
): void {
  const send = (channel: string, payload: unknown) => {
    getWindow()?.webContents.send(channel, payload)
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

  ipcMain.handle(IpcChannel.DeleteResource, async (_e, ref: ResourceRef) => {
    await manager.deleteResource(ref)
    return null
  })

  ipcMain.handle(IpcChannel.ApplyYaml, async (_e, _yaml: string) => {
    // YAML apply is implemented in a later milestone; placeholder keeps the
    // IPC surface stable for the renderer.
    throw new Error('ApplyYaml is not implemented yet')
  })

  ipcMain.handle(
    IpcChannel.GetLogs,
    async (_e, args: { pod: string; namespace: string; container?: string; streamId: string }) => {
      const stop = await manager.getLogs(args.pod, args.namespace, args.container, (data) =>
        send(IpcEvent.LogsChunk, {
          pod: args.pod,
          namespace: args.namespace,
          container: args.container,
          data,
        }),
      )
      send(IpcEvent.LogsEnded, { streamId: args.streamId })
      return stop
    },
  )

  ipcMain.handle(IpcChannel.StopLogs, () => null)

  // Resource watches push snapshots to the renderer.
  ipcMain.on('k8s:watch:start', (_e, query: ResourceQuery) => {
    manager.startWatch(query, (payload) => send(IpcEvent.ResourcesChanged, payload))
  })
  ipcMain.on('k8s:watch:stop', () => manager.stopAllWatches())
}

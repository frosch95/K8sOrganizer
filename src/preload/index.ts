import type {
  AnalysisRun,
  AnalysisRunSummary,
  ConnectionInfo,
  ExecArgs,
  ExecDataPayload,
  ExecEndedPayload,
  HelmInstallArgs,
  HelmReleaseDetail,
  HelmReleaseInfo,
  KubeContextInfo,
  LogsChunkPayload,
  LogsEndedPayload,
  MenuAction,
  NamespaceContentCount,
  NamespaceStats,
  PortForwardArgs,
  PortForwardInfo,
  PortForwardStatusPayload,
  ResourcePatch,
  ResourceQuery,
  ResourceRef,
  ResourcesChangedPayload,
  UpdateStatusPayload,
} from '@shared/ipc'
import { IpcChannel, IpcEvent } from '@shared/ipc'
import { contextBridge, ipcRenderer } from 'electron'

const api = {
  listContexts: (): Promise<KubeContextInfo[]> => ipcRenderer.invoke(IpcChannel.ListContexts),
  connect: (contextName: string): Promise<ConnectionInfo> =>
    ipcRenderer.invoke(IpcChannel.Connect, contextName),
  disconnect: (): Promise<null> => ipcRenderer.invoke(IpcChannel.Disconnect),
  getConnection: (): Promise<ConnectionInfo | null> => ipcRenderer.invoke(IpcChannel.GetConnection),
  listNamespaces: (): Promise<string[]> => ipcRenderer.invoke(IpcChannel.ListNamespaces),
  listNamespaceContents: (namespace: string): Promise<NamespaceContentCount[]> =>
    ipcRenderer.invoke(IpcChannel.ListNamespaceContents, namespace),
  listNamespaceStats: (): Promise<Record<string, NamespaceStats>> =>
    ipcRenderer.invoke(IpcChannel.ListNamespaceStats),
  listResources: (query: ResourceQuery): Promise<unknown[]> =>
    ipcRenderer.invoke(IpcChannel.ListResources, query),
  listCrds: (): Promise<unknown[]> => ipcRenderer.invoke(IpcChannel.ListCrds),
  getResource: (ref: ResourceRef): Promise<unknown> =>
    ipcRenderer.invoke(IpcChannel.GetResource, ref),
  listEvents: (ref: ResourceRef): Promise<unknown[]> =>
    ipcRenderer.invoke(IpcChannel.ListEvents, ref),
  applyYaml: (yaml: string): Promise<null> => ipcRenderer.invoke(IpcChannel.ApplyYaml, yaml),
  createYaml: (yaml: string): Promise<null> => ipcRenderer.invoke(IpcChannel.CreateYaml, yaml),
  deleteResource: (ref: ResourceRef): Promise<null> =>
    ipcRenderer.invoke(IpcChannel.DeleteResource, ref),
  patchResource: (args: ResourcePatch): Promise<null> =>
    ipcRenderer.invoke(IpcChannel.PatchResource, args),
  evictPod: (args: { namespace: string; name: string }): Promise<null> =>
    ipcRenderer.invoke(IpcChannel.EvictPod, args),
  getLogs: (args: {
    pod: string
    namespace: string
    container?: string
    streamId: string
    previous?: boolean
  }): Promise<unknown> => ipcRenderer.invoke(IpcChannel.GetLogs, args),
  stopLogs: (streamId: string): Promise<null> => ipcRenderer.invoke(IpcChannel.StopLogs, streamId),
  execStart: (args: ExecArgs): Promise<null> => ipcRenderer.invoke(IpcChannel.ExecStart, args),
  execStop: (streamId: string): Promise<null> => ipcRenderer.invoke(IpcChannel.ExecStop, streamId),
  execInput: (args: { streamId: string; data: string }): Promise<null> =>
    ipcRenderer.invoke(IpcChannel.ExecInput, args),
  execResize: (args: { streamId: string; cols: number; rows: number }): Promise<null> =>
    ipcRenderer.invoke(IpcChannel.ExecResize, args),
  portForwardStart: (args: PortForwardArgs): Promise<null> =>
    ipcRenderer.invoke(IpcChannel.PortForwardStart, args),
  portForwardList: (): Promise<PortForwardInfo[]> => ipcRenderer.invoke(IpcChannel.PortForwardList),
  onPortForwardsChanged: (cb: (forwards: PortForwardInfo[]) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, forwards: PortForwardInfo[]) => cb(forwards)
    ipcRenderer.on(IpcEvent.PortForwardsChanged, listener)
    return () => ipcRenderer.removeListener(IpcEvent.PortForwardsChanged, listener)
  },
  portForwardStop: (streamId: string): Promise<null> =>
    ipcRenderer.invoke(IpcChannel.PortForwardStop, streamId),
  listHelmReleases: (namespace?: string): Promise<HelmReleaseInfo[]> =>
    ipcRenderer.invoke(IpcChannel.ListHelmReleases, namespace),
  helmReleaseDetail: (args: { name: string; namespace: string }): Promise<HelmReleaseDetail> =>
    ipcRenderer.invoke(IpcChannel.HelmReleaseDetail, args),
  helmInstall: (args: HelmInstallArgs): Promise<unknown> =>
    ipcRenderer.invoke(IpcChannel.HelmInstall, args),
  helmUpgrade: (args: HelmInstallArgs): Promise<unknown> =>
    ipcRenderer.invoke(IpcChannel.HelmUpgrade, args),
  helmUninstall: (args: { name: string; namespace: string }): Promise<unknown> =>
    ipcRenderer.invoke(IpcChannel.HelmUninstall, args),
  startWatch: (query: ResourceQuery): void => ipcRenderer.send('k8s:watch:start', query),
  stopWatch: (): void => ipcRenderer.send('k8s:watch:stop'),
  startHelmWatch: (): void => ipcRenderer.send('k8s:helm-watch:start'),
  stopHelmWatch: (): void => ipcRenderer.send('k8s:helm-watch:stop'),
  onHelmReleasesChanged: (cb: (releases: HelmReleaseInfo[]) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, releases: HelmReleaseInfo[]) => cb(releases)
    ipcRenderer.on(IpcEvent.HelmReleasesChanged, listener)
    return () => ipcRenderer.removeListener(IpcEvent.HelmReleasesChanged, listener)
  },
  onResourcesChanged: (cb: (payload: ResourcesChangedPayload) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: ResourcesChangedPayload) =>
      cb(payload)
    ipcRenderer.on(IpcEvent.ResourcesChanged, listener)
    return () => ipcRenderer.removeListener(IpcEvent.ResourcesChanged, listener)
  },
  onConnectionChanged: (cb: (info: ConnectionInfo | null) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, info: ConnectionInfo | null) => cb(info)
    ipcRenderer.on(IpcEvent.ConnectionChanged, listener)
    return () => ipcRenderer.removeListener(IpcEvent.ConnectionChanged, listener)
  },
  onLogsChunk: (cb: (payload: LogsChunkPayload) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: LogsChunkPayload) => cb(payload)
    ipcRenderer.on(IpcEvent.LogsChunk, listener)
    return () => ipcRenderer.removeListener(IpcEvent.LogsChunk, listener)
  },
  onLogsEnded: (cb: (payload: LogsEndedPayload) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: LogsEndedPayload) => cb(payload)
    ipcRenderer.on(IpcEvent.LogsEnded, listener)
    return () => ipcRenderer.removeListener(IpcEvent.LogsEnded, listener)
  },
  onExecData: (cb: (payload: ExecDataPayload) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: ExecDataPayload) => cb(payload)
    ipcRenderer.on(IpcEvent.ExecData, listener)
    return () => ipcRenderer.removeListener(IpcEvent.ExecData, listener)
  },
  onExecEnded: (cb: (payload: ExecEndedPayload) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: ExecEndedPayload) => cb(payload)
    ipcRenderer.on(IpcEvent.ExecEnded, listener)
    return () => ipcRenderer.removeListener(IpcEvent.ExecEnded, listener)
  },
  onPortForwardStatus: (cb: (payload: PortForwardStatusPayload) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: PortForwardStatusPayload) =>
      cb(payload)
    ipcRenderer.on(IpcEvent.PortForwardStatus, listener)
    return () => ipcRenderer.removeListener(IpcEvent.PortForwardStatus, listener)
  },
  onMenuAction: (cb: (action: MenuAction) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, action: MenuAction) => cb(action)
    ipcRenderer.on(IpcEvent.MenuAction, listener)
    return () => ipcRenderer.removeListener(IpcEvent.MenuAction, listener)
  },
  runAnalysis: (): Promise<AnalysisRun> => ipcRenderer.invoke(IpcChannel.RunAnalysis),
  listAnalysisRuns: (): Promise<AnalysisRunSummary[]> =>
    ipcRenderer.invoke(IpcChannel.ListAnalysisRuns),
  getAnalysisRun: (id: string): Promise<AnalysisRun | null> =>
    ipcRenderer.invoke(IpcChannel.GetAnalysisRun, id),
  deleteAnalysisRun: (id: string): Promise<null> =>
    ipcRenderer.invoke(IpcChannel.DeleteAnalysisRun, id),
  checkForUpdates: (): Promise<UpdateStatusPayload> =>
    ipcRenderer.invoke(IpcChannel.CheckForUpdates),
  downloadUpdate: (): Promise<UpdateStatusPayload> => ipcRenderer.invoke(IpcChannel.DownloadUpdate),
  installUpdate: (): Promise<UpdateStatusPayload> => ipcRenderer.invoke(IpcChannel.InstallUpdate),
  getUpdateStatus: (): Promise<UpdateStatusPayload> =>
    ipcRenderer.invoke(IpcChannel.GetUpdateStatus),
  onUpdateStatus: (cb: (payload: UpdateStatusPayload) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: UpdateStatusPayload) => cb(payload)
    ipcRenderer.on(IpcEvent.UpdateStatus, listener)
    return () => ipcRenderer.removeListener(IpcEvent.UpdateStatus, listener)
  },
}

contextBridge.exposeInMainWorld('k8sorganizer', api)

export type K8sOrganizerApi = typeof api

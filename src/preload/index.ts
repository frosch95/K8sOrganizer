import type {
  AnalysisRun,
  AnalysisRunSummary,
  AppInfo,
  ConnectionInfo,
  ExecArgs,
  ExecDataPayload,
  ExecEndedPayload,
  HelmInstallArgs,
  HelmReleaseDetail,
  HelmReleaseInfo,
  KubeConfigChangedPayload,
  KubeConfigEntryKind,
  KubeConfigFileContent,
  KubeContextInfo,
  LogsArgs,
  LogsChunkPayload,
  LogsEndedPayload,
  NamespaceContentCount,
  NamespaceStats,
  PortForwardArgs,
  PortForwardInfo,
  PortForwardStatusPayload,
  ResourcePatch,
  ResourceQuery,
  ResourceRef,
  ResourcesChangedPayload,
  SaveKubeConfigEntryArgs,
  UpdateStatusPayload,
} from '@shared/ipc'
import { IpcChannel, IpcEvent } from '@shared/ipc'
import { contextBridge, ipcRenderer } from 'electron'

/** Subscribes to an ipcRenderer event; returns an unsubscribe function. */
const subscribe = <T>(channel: string, cb: (payload: T) => void): (() => void) => {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  listContexts: (): Promise<KubeContextInfo[]> => ipcRenderer.invoke(IpcChannel.ListContexts),
  connect: (contextName: string): Promise<ConnectionInfo> =>
    ipcRenderer.invoke(IpcChannel.Connect, contextName),
  disconnect: (): Promise<null> => ipcRenderer.invoke(IpcChannel.Disconnect),
  getConnection: (): Promise<ConnectionInfo | null> => ipcRenderer.invoke(IpcChannel.GetConnection),
  listKubeConfigFiles: (): Promise<string[]> => ipcRenderer.invoke(IpcChannel.ListKubeConfigFiles),
  listKubeConfigEntries: (file: string): Promise<KubeConfigFileContent> =>
    ipcRenderer.invoke(IpcChannel.ListKubeConfigEntries, file),
  saveKubeConfigEntry: (args: SaveKubeConfigEntryArgs): Promise<KubeConfigFileContent> =>
    ipcRenderer.invoke(IpcChannel.SaveKubeConfigEntry, args),
  deleteKubeConfigEntry: (args: {
    file: string
    kind: KubeConfigEntryKind
    name: string
  }): Promise<KubeConfigFileContent> => ipcRenderer.invoke(IpcChannel.DeleteKubeConfigEntry, args),
  setDefaultKubeContext: (args: {
    file: string
    contextName: string
  }): Promise<KubeConfigFileContent> => ipcRenderer.invoke(IpcChannel.SetDefaultKubeContext, args),
  onKubeConfigChanged: (cb: (payload: KubeConfigChangedPayload) => void): (() => void) =>
    subscribe(IpcEvent.KubeConfigChanged, cb),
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
  getLogs: (args: LogsArgs): Promise<unknown> => ipcRenderer.invoke(IpcChannel.GetLogs, args),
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
  onPortForwardsChanged: (cb: (forwards: PortForwardInfo[]) => void): (() => void) =>
    subscribe(IpcEvent.PortForwardsChanged, cb),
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
  startWatch: (query: ResourceQuery): void => ipcRenderer.send(IpcChannel.WatchStart, query),
  stopWatch: (): void => ipcRenderer.send(IpcChannel.WatchStop),
  startHelmWatch: (): void => ipcRenderer.send(IpcChannel.HelmWatchStart),
  stopHelmWatch: (): void => ipcRenderer.send(IpcChannel.HelmWatchStop),
  onHelmReleasesChanged: (cb: (releases: HelmReleaseInfo[]) => void): (() => void) =>
    subscribe(IpcEvent.HelmReleasesChanged, cb),
  onResourcesChanged: (cb: (payload: ResourcesChangedPayload) => void): (() => void) =>
    subscribe(IpcEvent.ResourcesChanged, cb),
  onConnectionChanged: (cb: (info: ConnectionInfo | null) => void): (() => void) =>
    subscribe(IpcEvent.ConnectionChanged, cb),
  onLogsChunk: (cb: (payload: LogsChunkPayload) => void): (() => void) =>
    subscribe(IpcEvent.LogsChunk, cb),
  onLogsEnded: (cb: (payload: LogsEndedPayload) => void): (() => void) =>
    subscribe(IpcEvent.LogsEnded, cb),
  onExecData: (cb: (payload: ExecDataPayload) => void): (() => void) =>
    subscribe(IpcEvent.ExecData, cb),
  onExecEnded: (cb: (payload: ExecEndedPayload) => void): (() => void) =>
    subscribe(IpcEvent.ExecEnded, cb),
  onPortForwardStatus: (cb: (payload: PortForwardStatusPayload) => void): (() => void) =>
    subscribe(IpcEvent.PortForwardStatus, cb),
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke(IpcChannel.GetAppInfo),
  getAutoUpdateEnabled: (): Promise<boolean> => ipcRenderer.invoke(IpcChannel.GetAutoUpdateEnabled),
  setAutoUpdateEnabled: (enabled: boolean): Promise<boolean> =>
    ipcRenderer.invoke(IpcChannel.SetAutoUpdateEnabled, enabled),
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
  onUpdateStatus: (cb: (payload: UpdateStatusPayload) => void): (() => void) =>
    subscribe(IpcEvent.UpdateStatus, cb),
}

contextBridge.exposeInMainWorld('k8sorganizer', api)

export type K8sOrganizerApi = typeof api

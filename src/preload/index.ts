import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { METHODS } from '@shared/types';

const api: Record<string, unknown> = {};
for (const method of METHODS) api[method] = (...args: unknown[]) => ipcRenderer.invoke(`app:${method}`, ...args);
// A dropped file's path can only be read here, beside the page.
api.pathForFile = (file: File) => webUtils.getPathForFile(file);
api.on = (event: string, handler: (payload: unknown) => void) => {
  const listener = (_: unknown, payload: unknown) => handler(payload);
  ipcRenderer.on(`event:${event}`, listener);
  return () => ipcRenderer.removeListener(`event:${event}`, listener);
};
contextBridge.exposeInMainWorld('app', api);

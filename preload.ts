import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('luma', {
  index: (request: unknown) => ipcRenderer.invoke('index', request),
  copyText: (text: string) => ipcRenderer.invoke('copyText', text),
  copyImage: (png: Uint8Array) => ipcRenderer.invoke('copyImage', png),
  services: () => ipcRenderer.invoke('services'),
  signup: (id: string) => ipcRenderer.invoke('signup', id),
  connect: (id: string, key: string, model: string, remember: boolean) =>
    ipcRenderer.invoke('connect', id, key, model, remember),
  forget: (id: string) => ipcRenderer.invoke('forget', id),
  generate: (id: string, task: string, text: string, focus?: string, length?: number) =>
    ipcRenderer.invoke('generate', id, task, text, focus, length),
  stop: () => ipcRenderer.invoke('stop'),
});

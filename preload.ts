import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('luma', {
  services: () => ipcRenderer.invoke('services'),
  signup: (id: string) => ipcRenderer.invoke('signup', id),
  connect: (id: string, key: string, model: string, remember: boolean) =>
    ipcRenderer.invoke('connect', id, key, model, remember),
  forget: (id: string) => ipcRenderer.invoke('forget', id),
  generate: (id: string, task: string, text: string) => ipcRenderer.invoke('generate', id, task, text),
  stop: () => ipcRenderer.invoke('stop'),
});

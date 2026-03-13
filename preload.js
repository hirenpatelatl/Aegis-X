const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  getJobs: () => ipcRenderer.invoke('get-jobs'),
  saveJobs: (jobs) => ipcRenderer.invoke('save-jobs', jobs),
  runJob: (job) => ipcRenderer.send('run-job', job),
  getRam: () => ipcRenderer.invoke('get-ram'),
  onChunk: (callback) => ipcRenderer.on('job-chunk', (event, data) => callback(data)),
  onDone: (callback) => ipcRenderer.on('job-done', (event, data) => callback(data))
});
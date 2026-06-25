import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  openFileDialog: () => ipcRenderer.invoke('open-file-dialog'),
  loadLibrary: () => ipcRenderer.invoke('load-library'),
  saveLibrary: (data: unknown) => ipcRenderer.invoke('save-library', data),
  loadSettings: () => ipcRenderer.invoke('load-settings'),
  saveSettings: (data: unknown) => ipcRenderer.invoke('save-settings', data),
  readFile: (filePath: string) => ipcRenderer.invoke('read-file', filePath),
  readFileBase64: (filePath: string) => ipcRenderer.invoke('read-file-base64', filePath),
  getFileInfo: (filePath: string) => ipcRenderer.invoke('get-file-info', filePath),
  txtOpen: (filePath: string) => ipcRenderer.invoke('txt-open', filePath),
  txtReadChunk: (filePath: string, offset: number, length: number) => ipcRenderer.invoke('txt-read-chunk', filePath, offset, length),
  txtClose: (filePath: string) => ipcRenderer.invoke('txt-close', filePath),
  txtScanChapters: (filePath: string) => ipcRenderer.invoke('txt-scan-chapters', filePath),
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  maximizeWindow: () => ipcRenderer.invoke('maximize-window'),
  closeWindow: () => ipcRenderer.invoke('close-window'),
  hideWindow: () => ipcRenderer.invoke('hide-window'),
  showWindow: () => ipcRenderer.invoke('show-window'),
  setOpacity: (opacity: number) => ipcRenderer.invoke('set-opacity', opacity),
  openDevTools: () => ipcRenderer.invoke('open-dev-tools')
})

declare global {
  interface Window {
    electronAPI: {
      openFileDialog: () => Promise<string[]>
      loadLibrary: () => Promise<{ books: Book[] }>
      saveLibrary: (data: unknown) => Promise<void>
      loadSettings: () => Promise<Settings>
      saveSettings: (data: unknown) => Promise<void>
      readFile: (filePath: string) => Promise<string>
      readFileBase64: (filePath: string) => Promise<string>
      getFileInfo: (filePath: string) => Promise<{ size: number; mtime: Date }>
      txtOpen: (filePath: string) => Promise<{ totalLength: number }>
      txtReadChunk: (filePath: string, offset: number, length: number) => Promise<string>
      txtClose: (filePath: string) => Promise<void>
      txtScanChapters: (filePath: string) => Promise<{ title: string; offset: number }[]>
      minimizeWindow: () => Promise<void>
      maximizeWindow: () => Promise<void>
      closeWindow: () => Promise<void>
      hideWindow: () => Promise<void>
      showWindow: () => Promise<void>
      setOpacity: (opacity: number) => Promise<void>
      openDevTools: () => Promise<void>
    }
  }
}

interface Chapter {
  id: string
  title: string
  start: number
  end: number
}

interface Book {
  id: string
  title: string
  author: string
  path: string
  type: 'txt' | 'epub'
  cover: string
  progress: number
  lastReadAt: string
  addedAt: string
  chapters?: Chapter[]
}

interface ReadingSettings {
  fontSize: number
  lineHeight: number
  fontFamily: string
  theme: 'white' | 'cream' | 'dark' | 'eye'
}

interface Settings {
  opacity: number
  hideOnBlur: boolean
  autoHideToolbar: boolean
  camouflageMode: 'normal' | 'word' | 'excel' | 'code'
  reading: ReadingSettings
}
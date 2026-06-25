const { app, BrowserWindow, ipcMain, globalShortcut, Tray, Menu, dialog, nativeImage } = require('electron')
const { resolve } = require('path')
const { readFileSync, writeFileSync, existsSync, mkdirSync } = require('fs')
const fs = require('fs/promises')
const iconv = require('iconv-lite')

let mainWindow = null
let tray = null

const appDataPath = resolve(app.getPath('appData'), 'NovelReader')
const libraryPath = resolve(appDataPath, 'library.json')
const settingsPath = resolve(appDataPath, 'settings.json')

function ensureDir() {
  if (!existsSync(appDataPath)) {
    mkdirSync(appDataPath, { recursive: true })
  }
}

function loadLibrary() {
  ensureDir()
  if (existsSync(libraryPath)) {
    return JSON.parse(readFileSync(libraryPath, 'utf-8'))
  }
  return { books: [] }
}

function saveLibrary(data) {
  writeFileSync(libraryPath, JSON.stringify(data, null, 2), 'utf-8')
}

function loadSettings() {
  ensureDir()
  if (existsSync(settingsPath)) {
    return JSON.parse(readFileSync(settingsPath, 'utf-8'))
  }
  return {
    opacity: 100,
    hideOnBlur: false,
    autoHideToolbar: true,
    camouflageMode: 'normal',
    reading: {
      fontSize: 16,
      lineHeight: 1.8,
      fontFamily: '微软雅黑',
      theme: 'cream'
    }
  }
}

function saveSettings(data) {
  writeFileSync(settingsPath, JSON.stringify(data, null, 2), 'utf-8')
}

function createTrayIcon() {
  // Create a simple 16x16 book icon using nativeImage
  const size = 16
  const canvas = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      // Blue book shape
      const isBookBody = x >= 2 && x < 14 && y >= 1 && y < 15
      const isBookSpine = x >= 2 && x < 4
      const isPageLine = y >= 5 && y < 6 && x >= 5 && x < 13
      if (isBookBody) {
        if (isBookSpine) {
          canvas[idx] = 41    // R
          canvas[idx + 1] = 128 // G
          canvas[idx + 2] = 185 // B
        } else {
          canvas[idx] = 52    // R
          canvas[idx + 1] = 152 // G
          canvas[idx + 2] = 219 // B
        }
        canvas[idx + 3] = 255 // A
      } else if (isPageLine) {
        canvas[idx] = 255
        canvas[idx + 1] = 255
        canvas[idx + 2] = 255
        canvas[idx + 3] = 200
      } else {
        canvas[idx + 3] = 0 // transparent
      }
    }
  }
  return nativeImage.createFromBuffer(canvas, { width: size, height: size })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    frame: false,
    titleBarStyle: 'hidden',
    transparent: true,
    webPreferences: {
      preload: resolve(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  // Try to load from vite dev server first, fallback to built files
  const devPorts = [5173, 5174, 5175]
  function tryLoadDevServer(index) {
    if (index >= devPorts.length) {
      mainWindow.loadFile(resolve(__dirname, '../renderer/index.html'))
      return
    }
    const url = `http://localhost:${devPorts[index]}`
    mainWindow.loadURL(url).catch(() => tryLoadDevServer(index + 1))
  }
  tryLoadDevServer(0)

  const settings = loadSettings()
  mainWindow.setOpacity(settings.opacity / 100)

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.on('blur', () => {
    const currentSettings = loadSettings()
    if (currentSettings.hideOnBlur && mainWindow) {
      mainWindow.hide()
    }
  })

  createTray()
  registerShortcuts()
}

function createTray() {
  try {
    const icon = createTrayIcon()
    tray = new Tray(icon)
    const contextMenu = Menu.buildFromTemplate([
      {
        label: '显示窗口',
        click: () => {
          if (mainWindow) {
            mainWindow.show()
            mainWindow.focus()
          }
        }
      },
      {
        label: '退出',
        click: () => {
          app.quit()
        }
      }
    ])
    tray.setToolTip('小说阅读器')
    tray.setContextMenu(contextMenu)
    tray.on('click', () => {
      if (mainWindow) {
        if (mainWindow.isVisible()) {
          mainWindow.hide()
        } else {
          mainWindow.show()
          mainWindow.focus()
        }
      }
    })
  } catch (e) {
    console.warn('Failed to create tray:', e.message)
  }
}

function registerShortcuts() {
  globalShortcut.register('Ctrl+Shift+H', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.hide()
      } else {
        mainWindow.show()
        mainWindow.focus()
      }
    }
  })

  globalShortcut.register('Ctrl+Shift+Up', () => {
    if (mainWindow) {
      const settings = loadSettings()
      const newOpacity = Math.min(100, settings.opacity + 10)
      settings.opacity = newOpacity
      saveSettings(settings)
      mainWindow.setOpacity(newOpacity / 100)
    }
  })

  globalShortcut.register('Ctrl+Shift+Down', () => {
    if (mainWindow) {
      const settings = loadSettings()
      const newOpacity = Math.max(10, settings.opacity - 10)
      settings.opacity = newOpacity
      saveSettings(settings)
      mainWindow.setOpacity(newOpacity / 100)
    }
  })
}

ipcMain.handle('open-file-dialog', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '小说文件', extensions: ['txt', 'epub'] },
      { name: '文本文件', extensions: ['txt'] },
      { name: 'EPUB文件', extensions: ['epub'] }
    ]
  })
  return result.filePaths
})

ipcMain.handle('load-library', () => {
  return loadLibrary()
})

ipcMain.handle('save-library', (_, data) => {
  saveLibrary(data)
})

ipcMain.handle('load-settings', () => {
  return loadSettings()
})

ipcMain.handle('save-settings', (_, data) => {
  saveSettings(data)
  if (mainWindow && data.opacity !== undefined) {
    mainWindow.setOpacity(data.opacity / 100)
  }
})

ipcMain.handle('read-file', (_, filePath) => {
  return readFileSync(filePath, 'utf-8')
})

ipcMain.handle('read-file-base64', (_, filePath) => {
  const buffer = readFileSync(filePath)
  return buffer.toString('base64')
})

// Chunked file reading — reads raw bytes, auto-detects encoding, caches decoded string in memory
const textCache = new Map<string, string>()

ipcMain.handle('txt-open', async (_, filePath: string) => {
  const raw = await fs.readFile(filePath)
  
  // Try UTF-8 first (most common); fall back to GBK (common for Chinese novels)
  let text: string
  if (isUtf8(raw)) {
    text = raw.toString('utf-8')
  } else {
    text = iconv.decode(raw, 'gbk')
  }
  
  textCache.set(filePath, text)
  return { totalLength: text.length }
})

ipcMain.handle('txt-read-chunk', async (_, filePath: string, offset: number, length: number) => {
  const text = textCache.get(filePath)
  if (!text) return ''
  return text.substring(offset, Math.min(offset + length, text.length))
})

ipcMain.handle('txt-close', async (_, filePath: string) => {
  textCache.delete(filePath)
})

// Scan chapters from cached decoded text — avoids sending entire file through IPC
ipcMain.handle('txt-scan-chapters', async (_, filePath: string) => {
  const text = textCache.get(filePath)
  if (!text) return []

  const lines = text.split('\n')
  const chapters: { title: string; offset: number }[] = []
  let offset = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (isChapterTitleMain(line)) {
      chapters.push({ title: line.trim(), offset })
    }
    offset += line.length + 1 // +1 for \n
  }

  return chapters
})

// Chapter title detection (duplicated from renderer for main-process use)
function isChapterTitleMain(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) return false
  if (/^\d{1,4}$/.test(trimmed)) return true
  if (/^第[零一二三四五六七八九十百千万\d]{1,8}[章回部卷节]/.test(trimmed)) return true
  if (/^(序章|楔子|尾声|后记|番外|终章|引子|前言)$/.test(trimmed)) return true
  if (/^第\d{1,4}[章回篇卷节部]/.test(trimmed)) return true
  if (/^chapter\s*\d+/i.test(trimmed)) return true
  if (/^(volume|vol|section|part|lesson)\s*\d+/i.test(trimmed)) return true
  if (/^(vol\.|no\.|ch\.|sec\.)\s*\d+/i.test(trimmed)) return true
  if (/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]+$/.test(trimmed)) return true
  if (/^第[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]+[章回部卷节]/.test(trimmed)) return true
  if (/^\d{1,4}[.、．\-\s]\d{0,4}$/.test(trimmed)) return true
  return false
}

// Quick UTF-8 validity check
function isUtf8(buf: Buffer): boolean {
  let i = 0
  while (i < buf.length && i < 8192) { // check first 8KB
    if (buf[i] < 0x80) { i++; continue }
    if ((buf[i] & 0xE0) === 0xC0) {
      if ((buf[i+1] & 0xC0) !== 0x80) return false
      i += 2
    } else if ((buf[i] & 0xF0) === 0xE0) {
      if ((buf[i+1] & 0xC0) !== 0x80 || (buf[i+2] & 0xC0) !== 0x80) return false
      i += 3
    } else if ((buf[i] & 0xF8) === 0xF0) {
      if ((buf[i+1] & 0xC0) !== 0x80 || (buf[i+2] & 0xC0) !== 0x80 || (buf[i+3] & 0xC0) !== 0x80) return false
      i += 4
    } else {
      return false
    }
  }
  return true
}

ipcMain.handle('open-dev-tools', () => {
  if (mainWindow) {
    mainWindow.webContents.openDevTools()
  }
})

ipcMain.handle('get-file-info', (_, filePath) => {
  const { statSync } = require('fs')
  const stats = statSync(filePath)
  return {
    size: stats.size,
    mtime: stats.mtime
  }
})

ipcMain.handle('minimize-window', () => {
  if (mainWindow) mainWindow.minimize()
})

ipcMain.handle('maximize-window', () => {
  if (mainWindow) {
    mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize()
  }
})

ipcMain.handle('close-window', () => {
  if (mainWindow) mainWindow.close()
})

ipcMain.handle('hide-window', () => {
  if (mainWindow) mainWindow.hide()
})

ipcMain.handle('show-window', () => {
  if (mainWindow) {
    mainWindow.show()
    mainWindow.focus()
  }
})

ipcMain.handle('set-opacity', (_, opacity) => {
  if (mainWindow) mainWindow.setOpacity(opacity / 100)
})

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
})
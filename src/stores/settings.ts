import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface ReadingSettings {
  fontSize: number
  lineHeight: number
  fontFamily: string
  theme: 'white' | 'cream' | 'dark' | 'eye'
}

export interface StealthSettings {
  opacity: number
  hideOnBlur: boolean
  autoHideToolbar: boolean
  camouflageMode: 'normal' | 'word' | 'excel' | 'code'
}

export interface ShortcutAction {
  action: string
  label: string
  keys: string[]
}

export const DEFAULT_SHORTCUTS: ShortcutAction[] = [
  { action: 'hide', label: '隐藏/显示窗口', keys: ['Ctrl', 'Shift', 'H'] },
  { action: 'toggleSidebar', label: '目录', keys: ['M'] },
  { action: 'toggleSettings', label: '设置', keys: ['S'] },
  { action: 'toggleTheme', label: '切换主题', keys: ['T'] },
  { action: 'prevChapter', label: '上一章', keys: ['Ctrl', 'ArrowLeft'] },
  { action: 'nextChapter', label: '下一章', keys: ['Ctrl', 'ArrowRight'] },
  { action: 'scrollUp', label: '上滚', keys: ['ArrowUp'] },
  { action: 'scrollDown', label: '下滚', keys: ['ArrowDown'] },
  { action: 'toggleMenu', label: '隐藏/显示工具栏', keys: ['Escape'] },
  { action: 'camouflage', label: '切换伪装模式', keys: ['C'] }
]

export const useSettingsStore = defineStore('settings', () => {
  const reading = ref<ReadingSettings>({
    fontSize: 16,
    lineHeight: 1.8,
    fontFamily: '微软雅黑',
    theme: 'cream'
  })

  const stealth = ref<StealthSettings>({
    opacity: 100,
    hideOnBlur: false,
    autoHideToolbar: true,
    camouflageMode: 'normal'
  })

  const shortcuts = ref<ShortcutAction[]>([...DEFAULT_SHORTCUTS])

  async function loadSettings() {
    const data = await window.electronAPI.loadSettings()
    if (data.reading) {
      reading.value = { ...reading.value, ...data.reading }
    }
    if (data.opacity !== undefined) {
      stealth.value.opacity = data.opacity
    }
    if (data.hideOnBlur !== undefined) {
      stealth.value.hideOnBlur = data.hideOnBlur
    }
    if (data.autoHideToolbar !== undefined) {
      stealth.value.autoHideToolbar = data.autoHideToolbar
    }
    if (data.camouflageMode) {
      stealth.value.camouflageMode = data.camouflageMode
    }
    if (data.shortcuts && Array.isArray(data.shortcuts)) {
      shortcuts.value = data.shortcuts
    }
  }

  async function saveSettings() {
    await window.electronAPI.saveSettings({
      ...stealth.value,
      reading: reading.value,
      shortcuts: shortcuts.value
    })
  }

  function setOpacity(opacity: number) {
    stealth.value.opacity = opacity
    window.electronAPI.setOpacity(opacity)
    saveSettings()
  }

  function setTheme(theme: 'white' | 'cream' | 'dark' | 'eye') {
    reading.value.theme = theme
    saveSettings()
  }

  function setFontSize(size: number) {
    reading.value.fontSize = size
    saveSettings()
  }

  function setLineHeight(height: number) {
    reading.value.lineHeight = height
    saveSettings()
  }

  function toggleHideOnBlur() {
    stealth.value.hideOnBlur = !stealth.value.hideOnBlur
    saveSettings()
  }

  function toggleAutoHideToolbar() {
    stealth.value.autoHideToolbar = !stealth.value.autoHideToolbar
    saveSettings()
  }

  function setCamouflageMode(mode: 'normal' | 'word' | 'excel' | 'code') {
    stealth.value.camouflageMode = mode
    saveSettings()
  }

  function updateShortcut(action: string, keys: string[]) {
    const idx = shortcuts.value.findIndex(s => s.action === action)
    if (idx !== -1) {
      shortcuts.value[idx].keys = keys
      saveSettings()
    }
  }

  function resetShortcuts() {
    shortcuts.value = [...DEFAULT_SHORTCUTS]
    saveSettings()
  }

  function getShortcutKeys(action: string): string[] {
    const shortcut = shortcuts.value.find(s => s.action === action)
    return shortcut?.keys || []
  }

  return {
    reading,
    stealth,
    shortcuts,
    loadSettings,
    saveSettings,
    setOpacity,
    setTheme,
    setFontSize,
    setLineHeight,
    toggleHideOnBlur,
    toggleAutoHideToolbar,
    setCamouflageMode,
    updateShortcut,
    resetShortcuts,
    getShortcutKeys
  }
})
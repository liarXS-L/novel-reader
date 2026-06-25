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
  }

  async function saveSettings() {
    await window.electronAPI.saveSettings({
      ...stealth.value,
      reading: reading.value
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

  return {
    reading,
    stealth,
    loadSettings,
    saveSettings,
    setOpacity,
    setTheme,
    setFontSize,
    setLineHeight,
    toggleHideOnBlur,
    toggleAutoHideToolbar,
    setCamouflageMode
  }
})
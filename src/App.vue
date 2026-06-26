<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useBooksStore } from '@/stores/books'
import { useSettingsStore } from '@/stores/settings'
import { BookOpen, Minus, Square, X } from 'lucide-vue-next'

const booksStore = useBooksStore()
const settingsStore = useSettingsStore()

function updateDarkMode(theme: string) {
  if (theme === 'dark') {
    document.documentElement.classList.add('dark')
  } else {
    document.documentElement.classList.remove('dark')
  }
}

onMounted(async () => {
  await booksStore.loadBooks()
  await settingsStore.loadSettings()
  updateDarkMode(settingsStore.reading.theme)
})

watch(() => settingsStore.reading.theme, (newTheme) => {
  updateDarkMode(newTheme)
})

function minimizeWindow() { window.electronAPI.minimizeWindow() }
function maximizeWindow() { window.electronAPI.maximizeWindow() }
function closeWindow() { window.electronAPI.closeWindow() }
</script>

<template>
  <div :class="[`theme-${settingsStore.reading.theme}`, 'h-full w-full flex flex-col']">
    <!-- Global Title Bar -->
    <div
      class="h-9 bg-gray-800 flex items-center justify-between select-none flex-shrink-0"
      style="-webkit-app-region: drag"
    >
      <div class="flex items-center gap-2 pl-3" style="-webkit-app-region: drag">
        <BookOpen :size="16" class="text-blue-400" />
        <span class="text-sm font-medium text-gray-200">小说阅读器</span>
      </div>
      <div class="flex items-center" style="-webkit-app-region: no-drag">
        <button
          @click.stop="minimizeWindow"
          class="w-11 h-9 flex items-center justify-center text-gray-400 hover:bg-gray-700 hover:text-white transition-colors"
          title="最小化"
        >
          <Minus :size="16" />
        </button>
        <button
          @click.stop="maximizeWindow"
          class="w-11 h-9 flex items-center justify-center text-gray-400 hover:bg-gray-700 hover:text-white transition-colors"
          title="最大化"
        >
          <Square :size="14" />
        </button>
        <button
          @click.stop="closeWindow"
          class="w-11 h-9 flex items-center justify-center text-gray-400 hover:bg-red-600 hover:text-white transition-colors"
          title="关闭"
        >
          <X :size="16" />
        </button>
      </div>
    </div>

    <!-- Page Content -->
    <div class="flex-1 overflow-hidden">
      <router-view />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useBooksStore } from '@/stores/books'
import { useReadingStore } from '@/stores/reading'
import { useSettingsStore } from '@/stores/settings'
import { Home, Menu, Settings, X, Moon, Sun, Eye, Type, Volume2, VolumeX, BookOpen, Zap, Bookmark, RotateCcw, Sparkles } from 'lucide-vue-next'

const route = useRoute()
const router = useRouter()
const booksStore = useBooksStore()
const readingStore = useReadingStore()
const settingsStore = useSettingsStore()

const showMenuBar = ref(true)
const showSidebar = ref(false)
const showSettings = ref(false)
const contentRef = ref<HTMLElement | null>(null)
const sidebarRef = ref<HTMLElement | null>(null)
const saveTimeout = ref<ReturnType<typeof setTimeout> | null>(null)
const isJumping = ref(false)
const isMuted = ref(false)
const editingShortcut = ref<string | null>(null)
const pendingKeys = ref<string[]>([])

const currentBook = computed(() => booksStore.getBookById(route.params.id as string))

const readingStyle = computed(() => ({
  fontSize: `${settingsStore.reading.fontSize}px`,
  lineHeight: settingsStore.reading.lineHeight,
  fontFamily: settingsStore.reading.fontFamily
}))

const contentHtml = computed(() => {
  if (!readingStore.content || !currentBook.value?.chapters?.length) {
    return escapeHtml(readingStore.content || '')
  }
  const content = readingStore.content
  const chapters = currentBook.value.chapters
  let result = ''
  let lastEnd = 0

  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i]
    const start = Math.min(ch.start, content.length)
    if (start < lastEnd) continue

    if (start > lastEnd) {
      result += escapeHtml(content.substring(lastEnd, start))
    }
    result += `<span id="ch-anchor-${i}" class="ch-anchor"></span>`
    lastEnd = start
  }

  if (lastEnd < content.length) {
    result += escapeHtml(content.substring(lastEnd))
  }

  return result
})

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

onMounted(async () => {
  const timeoutId = setTimeout(() => {
    if (readingStore.isLoading) {
      readingStore.error = '加载超时，请检查文件路径是否正确'
      readingStore.isLoading = false
    }
  }, 8000)

  await readingStore.loadBook(route.params.id as string)
  clearTimeout(timeoutId)

  if (currentBook.value && currentBook.value.progress > 0) {
    await readingStore.restoreProgress(currentBook.value.progress)
    await nextTick()
    await scrollToSavedPosition()
  }

  document.addEventListener('keydown', handleKeydown)
})

async function scrollToSavedPosition() {
  if (!contentRef.value || !currentBook.value) return

  const pct = currentBook.value.progress
  if (!pct) return

  isJumping.value = true

  // Wait for DOM to update after content loading
  await new Promise(resolve => setTimeout(resolve, 300))
  await nextTick()
  // Additional wait for Vue reactive updates and DOM rendering
  await new Promise(resolve => setTimeout(resolve, 200))

  const el = contentRef.value
  const charOffset = readingStore.savedCharOffset
  const loadedLen = readingStore.content.length

  // Use loaded content length to calculate scroll ratio
  // because scrollHeight reflects only the loaded content, not the entire file
  if (charOffset > 0 && loadedLen > 0) {
    const ratio = Math.min(charOffset / loadedLen, 1)
    el.scrollTop = Math.round(ratio * (el.scrollHeight - el.clientHeight))
  } else {
    const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight)
    el.scrollTop = Math.round((pct / 100) * maxScroll)
  }

  await new Promise(resolve => setTimeout(resolve, 100))
  isJumping.value = false
}

watch(showSidebar, (val) => {
  if (val && sidebarRef.value) {
    nextTick().then(() => {
      const activeEl = sidebarRef.value?.querySelector('.chapter-active')
      if (activeEl) activeEl.scrollIntoView({ block: 'center' })
    })
  }
})

onUnmounted(() => {
  document.removeEventListener('keydown', handleKeydown)
  if (saveTimeout.value) clearTimeout(saveTimeout.value)
  saveProgress()
})

function scheduleSave() {
  if (saveTimeout.value) clearTimeout(saveTimeout.value)
  saveTimeout.value = setTimeout(saveProgress, 2000)
}

function saveProgress() {
  if (!currentBook.value) return

  const pct = readingStore.currentProgress
  if (pct > 0) {
    const readingProgress = readingStore.buildReadingProgress()
    booksStore.updateProgress(currentBook.value.id, pct, readingProgress)
  }
}

function handleKeydown(e: KeyboardEvent) {
  const ctrl = e.ctrlKey
  const shift = e.shiftKey
  const alt = e.altKey
  const key = e.key

  for (const shortcut of settingsStore.shortcuts) {
    const { action, keys } = shortcut
    const hasCtrl = keys.includes('Ctrl')
    const hasShift = keys.includes('Shift')
    const hasAlt = keys.includes('Alt')
    const keyPart = keys.filter(k => !['Ctrl', 'Shift', 'Alt'].includes(k))[0]?.toLowerCase()

    if (ctrl === hasCtrl && shift === hasShift && alt === hasAlt) {
      if (key.toLowerCase() === keyPart?.toLowerCase()) {
        e.preventDefault()
        switch (action) {
          case 'hide':
            window.electronAPI.hideWindow()
            break
          case 'toggleSidebar':
            showSidebar.value = !showSidebar.value
            break
          case 'toggleSettings':
            showSettings.value = !showSettings.value
            break
          case 'toggleTheme':
            toggleTheme()
            break
          case 'prevChapter':
            goToPrevChapter()
            break
          case 'nextChapter':
            goToNextChapter()
            break
          case 'scrollUp':
            if (contentRef.value) contentRef.value.scrollTop -= 100
            break
          case 'scrollDown':
            if (contentRef.value) contentRef.value.scrollTop += 100
            break
          case 'toggleMenu':
            showMenuBar.value = !showMenuBar.value
            break
          case 'camouflage':
            cycleCamouflageMode()
            break
        }
        return
      }
    }
  }
}

function handleScroll() {
  if (!contentRef.value || isJumping.value) return
  const el = contentRef.value
  readingStore.updateProgress(el.scrollTop, el.scrollHeight, el.clientHeight)

  scheduleSave()
  updateChapterFromDom(el)

  if (readingStore.hasMoreContent && !readingStore.isLoadingMore) {
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 800
    if (nearBottom) {
      readingStore.loadNextChunk()
    }
  }
}

function updateChapterFromDom(container: HTMLElement) {
  if (!currentBook.value?.chapters?.length) return

  // Use savedCharOffset to calculate current chapter directly
  // This is more reliable than DOM-based detection, especially with lazy-loaded content
  const charOffset = readingStore.savedCharOffset
  const chapters = currentBook.value.chapters
  let bestIndex = 0

  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i].start <= charOffset) {
      bestIndex = i
    } else {
      break
    }
  }

  if (readingStore.currentChapterIndex !== bestIndex) {
    readingStore.currentChapterIndex = bestIndex
  }
}

function goBack() { router.push('/') }

async function goToPrevChapter() {
  if (currentBook.value?.chapters?.length && readingStore.currentChapterIndex > 0) {
    readingStore.currentChapterIndex--
    await jumpToChapter(readingStore.currentChapterIndex)
  }
}

async function goToNextChapter() {
  if (currentBook.value?.chapters?.length && readingStore.currentChapterIndex < currentBook.value.chapters.length - 1) {
    readingStore.currentChapterIndex++
    await jumpToChapter(readingStore.currentChapterIndex)
  }
}

async function jumpToChapter(index: number) {
  if (!currentBook.value?.chapters?.length || !contentRef.value) return
  const ch = currentBook.value.chapters[index]
  if (!ch) return

  isJumping.value = true
  const anchorId = `ch-anchor-${index}`

  await readingStore.loadUpToPosition(ch.start)
  await nextTick()

  const anchor = document.getElementById(anchorId)
  if (anchor) {
    anchor.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  isJumping.value = false
}

function cycleCamouflageMode() {
  const modes: ('normal' | 'word' | 'excel' | 'code')[] = ['normal', 'word', 'excel', 'code']
  const i = modes.indexOf(settingsStore.stealth.camouflageMode)
  settingsStore.setCamouflageMode(modes[(i + 1) % modes.length])
}

function toggleTheme() {
  const themes: ('white' | 'cream' | 'dark' | 'eye')[] = ['white', 'cream', 'dark', 'eye']
  const i = themes.indexOf(settingsStore.reading.theme)
  settingsStore.setTheme(themes[(i + 1) % themes.length])
}

function adjustFontSize(d: number) { settingsStore.setFontSize(Math.max(12, Math.min(32, settingsStore.reading.fontSize + d))) }
function adjustLineHeight(d: number) { settingsStore.setLineHeight(Math.round(Math.max(1.2, Math.min(3, settingsStore.reading.lineHeight + d)) * 10) / 10) }
function adjustOpacity(d: number) { settingsStore.setOpacity(Math.max(10, Math.min(100, settingsStore.stealth.opacity + d))) }
function formatTime(s: string) { const d = new Date(s); return `${d.getMonth() + 1}月${d.getDate()}日` }
function resetReading() { if (currentBook.value) { booksStore.updateProgress(currentBook.value.id, 0); jumpToChapter(0) } }

function startEditShortcut(action: string) {
  editingShortcut.value = action
  pendingKeys.value = [...(settingsStore.shortcuts.find(s => s.action === action)?.keys || [])]
}

function handleShortcutKeydown(e: KeyboardEvent) {
  if (!editingShortcut.value) return
  e.preventDefault()
  e.stopPropagation()

  const keys: string[] = []
  if (e.ctrlKey) keys.push('Ctrl')
  if (e.shiftKey) keys.push('Shift')
  if (e.altKey) keys.push('Alt')

  if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) {
    keys.push(e.key.length === 1 ? e.key.toUpperCase() : e.key)
    pendingKeys.value = keys
  }
}

function confirmShortcut() {
  if (editingShortcut.value && pendingKeys.value.length > 0) {
    settingsStore.updateShortcut(editingShortcut.value, pendingKeys.value)
  }
  editingShortcut.value = null
  pendingKeys.value = []
}

function cancelEdit() {
  editingShortcut.value = null
  pendingKeys.value = []
}

function formatKeys(keys: string[]): string {
  return keys.map(k => {
    if (k === 'ArrowLeft') return '←'
    if (k === 'ArrowRight') return '→'
    if (k === 'ArrowUp') return '↑'
    if (k === 'ArrowDown') return '↓'
    if (k === ' ') return 'Space'
    return k.length === 1 ? k.toUpperCase() : k
  }).join('+')
}

const themeClasses = computed(() => {
  const theme = settingsStore.reading.theme
  switch (theme) {
    case 'dark': return 'bg-gradient-to-br from-gray-950 via-gray-900 to-slate-900 text-gray-100'
    case 'eye': return 'bg-gradient-to-br from-emerald-50 via-green-50 to-teal-50 text-emerald-900'
    case 'cream': return 'bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 text-amber-900'
    case 'white':
    default: return 'bg-gradient-to-br from-white via-gray-50 to-slate-100 text-gray-900'
  }
})

const sidebarThemeClasses = computed(() => {
  const theme = settingsStore.reading.theme
  switch (theme) {
    case 'dark': return 'bg-gray-900/95 backdrop-blur-xl border-gray-800 shadow-2xl'
    case 'eye': return 'bg-white/95 backdrop-blur-xl border-emerald-200 shadow-2xl'
    case 'cream': return 'bg-white/95 backdrop-blur-xl border-amber-200 shadow-2xl'
    case 'white':
    default: return 'bg-white/95 backdrop-blur-xl border-gray-200 shadow-2xl'
  }
})

const toolbarThemeClasses = computed(() => {
  const theme = settingsStore.reading.theme
  switch (theme) {
    case 'dark': return 'bg-gray-900/80 backdrop-blur-xl border-gray-800 text-gray-300 shadow-lg'
    case 'eye': return 'bg-emerald-100/80 backdrop-blur-xl border-emerald-200 text-emerald-800 shadow-lg'
    case 'cream': return 'bg-amber-100/80 backdrop-blur-xl border-amber-200 text-amber-800 shadow-lg'
    case 'white':
    default: return 'bg-white/80 backdrop-blur-xl border-gray-200 text-gray-700 shadow-lg'
  }
})

const cardThemeClasses = computed(() => {
  const theme = settingsStore.reading.theme
  switch (theme) {
    case 'dark': return 'bg-gray-800/50 backdrop-blur-sm border-gray-700/50'
    case 'eye': return 'bg-white/60 backdrop-blur-sm border-emerald-100'
    case 'cream': return 'bg-white/60 backdrop-blur-sm border-amber-100'
    case 'white':
    default: return 'bg-white/60 backdrop-blur-sm border-gray-100'
  }
})
</script>

<template>
  <div
    :class="[
      'h-full w-full flex flex-col overflow-hidden transition-all duration-500 ease-out p-4 md:p-6',
      themeClasses,
      settingsStore.stealth.camouflageMode === 'word' ? 'camouflage-word' : '',
      settingsStore.stealth.camouflageMode === 'excel' ? 'camouflage-excel' : '',
      settingsStore.stealth.camouflageMode === 'code' ? 'camouflage-code' : ''
    ]"
    :style="{ opacity: settingsStore.stealth.opacity / 100 }"
  >
    <!-- ======== Floating Menu Bar ======== -->
    <div
      :class="[
        'h-12 flex items-center justify-between px-4 rounded-xl flex-shrink-0 transition-all duration-300 ease-out',
        toolbarThemeClasses,
        showMenuBar ? 'opacity-100 translate-y-0 mb-3' : 'opacity-0 -translate-y-full h-0 mb-0 border-0 p-0 overflow-hidden'
      ]"
    >
      <div class="flex items-center gap-2">
        <button
          @click="goBack"
          class="group w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300 hover:bg-white/10 hover:scale-105"
          title="返回书架"
        >
          <Home class="w-5 h-5 transition-transform duration-300 group-hover:-translate-x-0.5" />
        </button>
        <button
          @click="showSidebar = !showSidebar"
          class="group w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300 hover:bg-white/10 hover:scale-105"
          title="目录"
        >
          <Menu class="w-5 h-5 transition-transform duration-300 group-hover:rotate-90" />
        </button>
        <div class="ml-3 max-w-xs lg:max-w-sm">
          <p class="text-sm font-semibold truncate">{{ currentBook?.title || '未知书名' }}</p>
          <p class="text-xs opacity-60">{{ currentBook?.chapters?.[readingStore.currentChapterIndex]?.title || '' }}</p>
        </div>
      </div>

      <div class="flex items-center gap-1">
        <button
          @click="toggleTheme"
          class="group w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300 hover:bg-white/10 hover:scale-105"
          title="切换主题"
        >
          <Moon v-if="settingsStore.reading.theme !== 'dark'" class="w-5 h-5 transition-colors duration-300 group-hover:text-indigo-400" />
          <Sun v-else class="w-5 h-5 transition-colors duration-300 group-hover:text-amber-400" />
        </button>
        <button
          @click="isMuted = !isMuted"
          class="group w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300 hover:bg-white/10 hover:scale-105"
          title="静音"
        >
          <VolumeX v-if="isMuted" class="w-5 h-5 transition-colors duration-300 group-hover:text-red-400" />
          <Volume2 v-else class="w-5 h-5 transition-colors duration-300 group-hover:text-indigo-400" />
        </button>
        <button
          @click="showSettings = !showSettings"
          class="group w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300 hover:bg-white/10 hover:scale-105"
          title="设置"
        >
          <Settings class="w-5 h-5 transition-transform duration-300 group-hover:rotate-180" />
        </button>
      </div>
    </div>

    <!-- ======== Main Content ======== -->
    <div class="flex-1 flex overflow-hidden relative">
      <!-- Sidebar -->
      <div
        ref="sidebarRef"
        :class="[
          'w-72 border overflow-auto transition-all duration-300 ease-out absolute left-3 top-0 bottom-3 z-30 rounded-xl',
          sidebarThemeClasses,
          showSidebar ? 'translate-x-0' : '-translate-x-[calc(100%+0.75rem)]'
        ]"
        @click.stop
      >
        <div class="p-5">
          <div class="flex items-center justify-between mb-6">
            <div class="flex items-center gap-3">
              <div class="w-11 h-11 rounded-xl bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 flex items-center justify-center shadow-lg shadow-indigo-500/30">
                <BookOpen class="w-6 h-6 text-white" />
              </div>
              <div>
                <h3 class="font-bold text-base">{{ currentBook?.title || '目录' }}</h3>
                <p class="text-xs opacity-60">{{ currentBook?.chapters?.length || 0 }} 章</p>
              </div>
            </div>
            <button
              @click="showSidebar = false"
              class="group w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-300 hover:bg-white/10 hover:scale-110"
            >
              <X class="w-5 h-5" />
            </button>
          </div>

          <div class="relative mb-6">
            <input
              type="text"
              placeholder="搜索章节..."
              class="w-full pl-10 pr-4 py-3 rounded-xl bg-white/50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all duration-300"
            />
            <div class="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Bookmark class="w-4 h-4 opacity-40" />
            </div>
          </div>

          <div class="space-y-1 max-h-[calc(100vh-280px)] overflow-y-auto pr-2 custom-scrollbar">
            <div
              v-for="(ch, i) in currentBook?.chapters"
              :key="ch.id"
              :class="[
                'px-4 py-3 rounded-xl cursor-pointer text-sm transition-all duration-300 flex items-center gap-3 group',
                i === readingStore.currentChapterIndex
                  ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-500/30 chapter-active'
                  : settingsStore.reading.theme === 'dark'
                    ? 'hover:bg-gray-800 text-gray-300'
                    : 'hover:bg-gray-100 text-gray-700'
              ]"
              @click="showSidebar = false; readingStore.currentChapterIndex = i; jumpToChapter(i)"
            >
              <span
                :class="[
                  'w-7 h-7 rounded-lg flex items-center justify-center text-xs font-semibold transition-all duration-300',
                  i === readingStore.currentChapterIndex ? 'bg-white/20' : 'bg-gray-200 dark:bg-gray-700 group-hover:bg-indigo-200 dark:group-hover:bg-gray-600'
                ]"
              >
                {{ i + 1 }}
              </span>
              <span class="flex-1 truncate">{{ ch.title }}</span>
              <ChevronRight
                :class="[
                  'w-4 h-4 transition-all duration-300',
                  i === readingStore.currentChapterIndex ? 'opacity-100' : 'opacity-0 group-hover:opacity-40'
                ]"
              />
            </div>
            <div v-if="!currentBook?.chapters?.length" class="text-center py-16">
              <div class="w-16 h-16 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center mx-auto mb-4">
                <BookOpen class="w-8 h-8 opacity-40" />
              </div>
              <p class="text-sm opacity-60">暂无章节目录</p>
            </div>
          </div>
        </div>
      </div>

      <!-- Reader Area -->
      <div class="flex-1 overflow-auto rounded-2xl relative" ref="contentRef" @scroll="handleScroll">
        <!-- Restore Toast -->
        <div
          v-if="readingStore.restoreMessage"
          class="absolute top-4 left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-xl text-sm font-medium shadow-lg transition-all duration-300"
          :class="toolbarThemeClasses"
        >
          <div class="flex items-center gap-2">
            <Sparkles class="w-4 h-4 text-amber-400" />
            <span>{{ readingStore.restoreMessage }}</span>
          </div>
        </div>

        <!-- Loading -->
        <div v-if="readingStore.isLoading" class="h-full flex flex-col items-center justify-center gap-6 p-8">
          <div class="relative">
            <div class="w-14 h-14 border-4 border-indigo-500/30 rounded-full animate-pulse" />
            <div class="absolute inset-0 w-14 h-14 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin" />
          </div>
          <p class="text-sm opacity-60">正在加载...</p>
        </div>

        <!-- Error -->
        <div v-else-if="readingStore.error" class="h-full flex flex-col items-center justify-center gap-6 p-8">
          <div class="w-20 h-20 rounded-2xl bg-gradient-to-br from-red-500/20 to-orange-500/20 flex items-center justify-center mb-4">
            <X class="w-10 h-10 text-red-500" />
          </div>
          <h3 class="text-xl font-bold">加载失败</h3>
          <p class="text-sm opacity-60 text-center">{{ readingStore.error }}</p>
          <button
            @click="goBack"
            class="mt-4 px-8 py-3 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 text-white rounded-xl font-medium hover:shadow-xl hover:shadow-indigo-500/30 transition-all duration-300 hover:scale-105"
          >
            返回书架
          </button>
        </div>

        <!-- Empty -->
        <div v-else-if="!readingStore.content" class="h-full flex flex-col items-center justify-center gap-6 p-8">
          <div class="w-20 h-20 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center mb-4">
            <BookOpen class="w-10 h-10 opacity-40" />
          </div>
          <h3 class="text-xl font-bold opacity-60">暂无内容</h3>
          <button
            @click="goBack"
            class="mt-4 px-8 py-3 bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 text-white rounded-xl font-medium hover:shadow-xl hover:shadow-indigo-500/30 transition-all duration-300 hover:scale-105"
          >
            返回书架
          </button>
        </div>

        <!-- Content with anchors -->
        <div v-else class="p-4 md:p-8 lg:p-12 min-h-full">
          <article class="max-w-3xl mx-auto">
            <div
              :class="[
                'reader-text whitespace-pre-wrap break-words leading-relaxed',
                'p-5 md:p-8 lg:p-10 rounded-xl',
                cardThemeClasses
              ]"
              :style="readingStyle"
              v-html="contentHtml"
            />
          </article>

          <!-- Loading more indicator -->
          <div v-if="readingStore.isLoadingMore" class="flex items-center justify-center py-12">
            <div class="relative">
              <div class="w-8 h-8 border-2 border-indigo-500/30 rounded-full animate-pulse" />
              <div class="absolute inset-0 w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
            </div>
            <span class="ml-3 text-sm opacity-60">加载更多内容...</span>
          </div>
          <div v-else-if="!readingStore.hasMoreContent" class="text-center py-12">
            <div class="inline-flex items-center gap-3 px-6 py-3 rounded-full bg-gradient-to-r from-indigo-500/10 to-purple-500/10 text-sm">
              <Zap class="w-5 h-5 text-indigo-500" />
              <span class="font-medium">已完成阅读</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Settings Panel -->
      <div
        :class="[
          'w-72 border overflow-auto transition-all duration-300 ease-out absolute right-3 top-0 bottom-3 z-30 rounded-xl',
          sidebarThemeClasses,
          showSettings ? 'translate-x-0' : 'translate-x-[calc(100%+0.75rem)]'
        ]"
        @click.stop
      >
        <div class="p-5">
          <div class="flex items-center justify-between mb-6">
            <div class="flex items-center gap-3">
              <div class="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500 via-orange-500 to-red-500 flex items-center justify-center shadow-lg shadow-amber-500/30">
                <Settings class="w-6 h-6 text-white" />
              </div>
              <div>
                <h3 class="font-bold text-base">阅读设置</h3>
                <p class="text-xs opacity-60">自定义您的阅读体验</p>
              </div>
            </div>
            <button
              @click="showSettings = false"
              class="group w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-300 hover:bg-white/10 hover:scale-110"
            >
              <X class="w-5 h-5" />
            </button>
          </div>

          <div class="space-y-4">
            <!-- Font Size -->
            <div :class="['rounded-xl p-4 transition-all duration-300', cardThemeClasses]">
              <div class="flex items-center gap-3 mb-4">
                <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500/20 to-purple-500/20 flex items-center justify-center">
                  <Type class="w-5 h-5 text-indigo-500" />
                </div>
                <h4 class="font-semibold">字体大小</h4>
              </div>
              <div class="flex items-center gap-4">
                <button
                  @click="adjustFontSize(-1)"
                  :class="[
                    'w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300',
                    'hover:scale-110',
                    settingsStore.reading.theme === 'dark' ? 'bg-gray-700 hover:bg-gray-600' : 'bg-white hover:bg-gray-100'
                  ]"
                >
                  <span class="text-lg font-bold">-</span>
                </button>
                <input
                  type="range"
                  :value="settingsStore.reading.fontSize"
                  min="12"
                  max="32"
                  @input="(e:any) => settingsStore.setFontSize(Number(e.target.value))"
                  class="flex-1 h-2.5 bg-gray-200 dark:bg-gray-700 rounded-full appearance-none cursor-pointer slider-indigo"
                />
                <button
                  @click="adjustFontSize(1)"
                  :class="[
                    'w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300',
                    'hover:scale-110',
                    settingsStore.reading.theme === 'dark' ? 'bg-gray-700 hover:bg-gray-600' : 'bg-white hover:bg-gray-100'
                  ]"
                >
                  <span class="text-lg font-bold">+</span>
                </button>
              </div>
              <div class="flex items-center justify-between mt-3">
                <span class="text-xs opacity-60">12px</span>
                <span class="text-lg font-bold text-indigo-500">{{ settingsStore.reading.fontSize }}px</span>
                <span class="text-xs opacity-60">32px</span>
              </div>
            </div>

            <!-- Line Height -->
            <div :class="['rounded-xl p-4 transition-all duration-300', cardThemeClasses]">
              <div class="flex items-center gap-3 mb-3">
                <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-500/20 to-pink-500/20 flex items-center justify-center">
                  <Eye class="w-5 h-5 text-purple-500" />
                </div>
                <h4 class="font-semibold">行间距</h4>
              </div>
              <div class="flex items-center gap-4">
                <button
                  @click="adjustLineHeight(-0.1)"
                  :class="[
                    'w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300',
                    'hover:scale-110',
                    settingsStore.reading.theme === 'dark' ? 'bg-gray-700 hover:bg-gray-600' : 'bg-white hover:bg-gray-100'
                  ]"
                >
                  <span class="text-lg font-bold">-</span>
                </button>
                <input
                  type="range"
                  :value="settingsStore.reading.lineHeight"
                  min="1.2"
                  max="3"
                  step="0.1"
                  @input="(e:any) => settingsStore.setLineHeight(Number(e.target.value))"
                  class="flex-1 h-2.5 bg-gray-200 dark:bg-gray-700 rounded-full appearance-none cursor-pointer slider-purple"
                />
                <button
                  @click="adjustLineHeight(0.1)"
                  :class="[
                    'w-10 h-10 rounded-xl flex items-center justify-center transition-all duration-300',
                    'hover:scale-110',
                    settingsStore.reading.theme === 'dark' ? 'bg-gray-700 hover:bg-gray-600' : 'bg-white hover:bg-gray-100'
                  ]"
                >
                  <span class="text-lg font-bold">+</span>
                </button>
              </div>
              <div class="flex items-center justify-between mt-3">
                <span class="text-xs opacity-60">1.2</span>
                <span class="text-lg font-bold text-purple-500">{{ settingsStore.reading.lineHeight }}</span>
                <span class="text-xs opacity-60">3.0</span>
              </div>
            </div>

            <!-- Theme -->
            <div :class="['rounded-xl p-4 transition-all duration-300', cardThemeClasses]">
              <div class="flex items-center gap-3 mb-3">
                <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/20 to-teal-500/20 flex items-center justify-center">
                  <Moon class="w-5 h-5 text-emerald-500" />
                </div>
                <h4 class="font-semibold">主题</h4>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <button
                  :class="[
                    'px-4 py-3 rounded-xl font-medium text-sm transition-all duration-300 relative overflow-hidden',
                    settingsStore.reading.theme === 'white'
                      ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-500/30'
                      : 'bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600'
                  ]"
                  @click="settingsStore.setTheme('white')"
                >
                  <div v-if="settingsStore.reading.theme === 'white'" class="absolute top-1 right-1">
                    <Sparkles class="w-4 h-4" />
                  </div>
                  白色
                </button>
                <button
                  :class="[
                    'px-4 py-3 rounded-xl font-medium text-sm transition-all duration-300 relative overflow-hidden',
                    settingsStore.reading.theme === 'cream'
                      ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-500/30'
                      : 'bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600'
                  ]"
                  @click="settingsStore.setTheme('cream')"
                >
                  <div v-if="settingsStore.reading.theme === 'cream'" class="absolute top-1 right-1">
                    <Sparkles class="w-4 h-4" />
                  </div>
                  米色
                </button>
                <button
                  :class="[
                    'px-4 py-3 rounded-xl font-medium text-sm transition-all duration-300 relative overflow-hidden',
                    settingsStore.reading.theme === 'dark'
                      ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-500/30'
                      : 'bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600'
                  ]"
                  @click="settingsStore.setTheme('dark')"
                >
                  <div v-if="settingsStore.reading.theme === 'dark'" class="absolute top-1 right-1">
                    <Sparkles class="w-4 h-4" />
                  </div>
                  深色
                </button>
                <button
                  :class="[
                    'px-4 py-3 rounded-xl font-medium text-sm transition-all duration-300 relative overflow-hidden',
                    settingsStore.reading.theme === 'eye'
                      ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-500/30'
                      : 'bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600'
                  ]"
                  @click="settingsStore.setTheme('eye')"
                >
                  <div v-if="settingsStore.reading.theme === 'eye'" class="absolute top-1 right-1">
                    <Sparkles class="w-4 h-4" />
                  </div>
                  护眼
                </button>
              </div>
            </div>

            <!-- Stealth Settings -->
            <div :class="['rounded-xl p-4 transition-all duration-300', cardThemeClasses]">
              <div class="flex items-center gap-3 mb-3">
                <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500/20 to-red-500/20 flex items-center justify-center">
                  <Eye class="w-5 h-5 text-orange-500" />
                </div>
                <h4 class="font-semibold">隐蔽设置</h4>
              </div>

              <!-- Opacity -->
              <div class="mb-4">
                <div class="flex justify-between mb-2">
                  <span class="text-sm font-medium">透明度</span>
                  <span class="text-sm font-bold text-orange-500">{{ settingsStore.stealth.opacity }}%</span>
                </div>
                <div class="flex items-center gap-4">
                  <button
                    @click="adjustOpacity(-10)"
                    :class="[
                      'w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-300',
                      'hover:scale-110',
                      settingsStore.reading.theme === 'dark' ? 'bg-gray-700 hover:bg-gray-600' : 'bg-white hover:bg-gray-100'
                    ]"
                  >
                    <span class="text-base font-bold">-</span>
                  </button>
                  <input
                    type="range"
                    :value="settingsStore.stealth.opacity"
                    min="10"
                    max="100"
                    @input="(e:any) => settingsStore.setOpacity(Number(e.target.value))"
                    class="flex-1 h-2.5 bg-gray-200 dark:bg-gray-700 rounded-full appearance-none cursor-pointer slider-orange"
                  />
                  <button
                    @click="adjustOpacity(10)"
                    :class="[
                      'w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-300',
                      'hover:scale-110',
                      settingsStore.reading.theme === 'dark' ? 'bg-gray-700 hover:bg-gray-600' : 'bg-white hover:bg-gray-100'
                    ]"
                  >
                    <span class="text-base font-bold">+</span>
                  </button>
                </div>
              </div>

              <!-- Camouflage Mode -->
              <div class="mb-4">
                <span class="text-sm font-medium mb-2 block">伪装模式</span>
                <div class="grid grid-cols-2 gap-2">
                  <button
                    :class="[
                      'px-4 py-2.5 rounded-xl text-sm transition-all duration-300',
                      settingsStore.stealth.camouflageMode === 'normal'
                        ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/30'
                        : 'bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600'
                    ]"
                    @click="settingsStore.setCamouflageMode('normal')"
                  >
                    正常
                  </button>
                  <button
                    :class="[
                      'px-4 py-2.5 rounded-xl text-sm transition-all duration-300',
                      settingsStore.stealth.camouflageMode === 'word'
                        ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/30'
                        : 'bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600'
                    ]"
                    @click="settingsStore.setCamouflageMode('word')"
                  >
                    Word
                  </button>
                  <button
                    :class="[
                      'px-4 py-2.5 rounded-xl text-sm transition-all duration-300',
                      settingsStore.stealth.camouflageMode === 'excel'
                        ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/30'
                        : 'bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600'
                    ]"
                    @click="settingsStore.setCamouflageMode('excel')"
                  >
                    Excel
                  </button>
                  <button
                    :class="[
                      'px-4 py-2.5 rounded-xl text-sm transition-all duration-300',
                      settingsStore.stealth.camouflageMode === 'code'
                        ? 'bg-indigo-500 text-white shadow-lg shadow-indigo-500/30'
                        : 'bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600'
                    ]"
                    @click="settingsStore.setCamouflageMode('code')"
                  >
                    代码
                  </button>
                </div>
              </div>

              <!-- Toggle Options -->
              <div class="space-y-2">
                <label class="flex items-center gap-3 cursor-pointer group">
                  <div class="relative">
                    <input
                      type="checkbox"
                      :checked="settingsStore.stealth.hideOnBlur"
                      @change="settingsStore.toggleHideOnBlur"
                      class="peer sr-only"
                    />
                    <div class="w-11 h-6 bg-gray-200 dark:bg-gray-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-500" />
                  </div>
                  <span class="text-sm group-hover:text-indigo-500 transition-colors">失去焦点时隐藏</span>
                </label>
                <label class="flex items-center gap-3 cursor-pointer group">
                  <div class="relative">
                    <input
                      type="checkbox"
                      :checked="settingsStore.stealth.autoHideToolbar"
                      @change="settingsStore.toggleAutoHideToolbar"
                      class="peer sr-only"
                    />
                    <div class="w-11 h-6 bg-gray-200 dark:bg-gray-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-500" />
                  </div>
                  <span class="text-sm group-hover:text-indigo-500 transition-colors">自动隐藏工具栏</span>
                </label>
              </div>
            </div>

            <!-- Reset Progress -->
            <div :class="['rounded-xl p-4 transition-all duration-300', cardThemeClasses]">
              <button
                @click="resetReading"
                class="w-full flex items-center justify-center gap-3 px-6 py-3 rounded-xl bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-all duration-300 hover:scale-[1.02]"
              >
                <RotateCcw class="w-5 h-5" />
                <span class="font-medium">重置阅读进度</span>
              </button>
            </div>

            <!-- Shortcuts -->
            <div :class="['rounded-xl p-4 transition-all duration-300', cardThemeClasses]">
              <div class="flex items-center justify-between mb-3">
                <h4 class="font-semibold">快捷键</h4>
                <button
                  @click="settingsStore.resetShortcuts()"
                  class="text-xs text-indigo-500 hover:text-indigo-600 opacity-70 hover:opacity-100 transition-opacity"
                >
                  重置默认
                </button>
              </div>

              <!-- Editing overlay -->
              <div
                v-if="editingShortcut"
                class="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
                @keydown="handleShortcutKeydown"
              >
                <div :class="['rounded-xl p-6 w-72', cardThemeClasses]">
                  <h4 class="font-semibold mb-4">按下快捷键...</h4>
                  <div class="flex items-center justify-center gap-2 mb-4 p-4 rounded-xl border-2 border-dashed border-indigo-500/50 min-h-12">
                    <kbd
                      v-for="(k, i) in pendingKeys"
                      :key="i"
                      class="px-3 py-1.5 rounded-lg bg-indigo-500/20 text-indigo-500 font-mono text-sm font-medium"
                    >
                      {{ formatKeys([k]) }}
                    </kbd>
                    <span v-if="pendingKeys.length === 0" class="text-sm opacity-50">等待输入</span>
                  </div>
                  <div class="flex gap-2">
                    <button
                      @click="cancelEdit"
                      class="flex-1 px-4 py-2 rounded-lg bg-gray-200 dark:bg-gray-700 text-sm font-medium hover:opacity-80 transition-opacity"
                    >
                      取消
                    </button>
                    <button
                      @click="confirmShortcut"
                      :disabled="pendingKeys.length === 0"
                      :class="[
                        'flex-1 px-4 py-2 rounded-lg text-sm font-medium transition-opacity',
                        pendingKeys.length === 0
                          ? 'bg-gray-300 dark:bg-gray-600 opacity-50 cursor-not-allowed'
                          : 'bg-indigo-500 text-white hover:bg-indigo-600'
                      ]"
                    >
                      确认
                    </button>
                  </div>
                </div>
              </div>

              <div class="space-y-2 max-h-60 overflow-y-auto pr-1">
                <div
                  v-for="shortcut in settingsStore.shortcuts"
                  :key="shortcut.action"
                  class="flex items-center justify-between group cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg p-2 -mx-2 transition-colors"
                  @click="startEditShortcut(shortcut.action)"
                >
                  <span class="text-sm opacity-70">{{ shortcut.label }}</span>
                  <kbd class="px-2 py-1 rounded-lg bg-gray-200 dark:bg-gray-700 font-mono text-xs font-medium group-hover:bg-indigo-100 dark:group-hover:bg-indigo-900/30 group-hover:text-indigo-600 transition-colors">
                    {{ formatKeys(shortcut.keys) }}
                  </kbd>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Overlays -->
    <div
      v-if="showSidebar || showSettings"
      class="absolute inset-0 bg-black/30 backdrop-blur-sm z-20 transition-opacity duration-300"
      @click="showSidebar = false; showSettings = false"
    />
  </div>
</template>

<style scoped>
.camouflage-word { background-color: #ffffff !important; color: #000000 !important; }
.camouflage-excel { background-color: #ffffff !important; color: #000000 !important; background-image: linear-gradient(to right, #e5e7eb 1px, transparent 1px), linear-gradient(to bottom, #e5e7eb 1px, transparent 1px); background-size: 20px 20px; }
.camouflage-code { background-color: #1e1e1e !important; color: #d4d4d4 !important; font-family: 'Consolas', monospace !important; }
.camouflage-code .reader-text { font-family: 'Consolas', monospace !important; color: #4ec9b0 !important; }

:deep(.ch-anchor) { display: block; height: 0; }

.custom-scrollbar::-webkit-scrollbar {
  width: 5px;
}

.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}

.custom-scrollbar::-webkit-scrollbar-thumb {
  background: rgba(99, 102, 241, 0.3);
  border-radius: 3px;
}

.custom-scrollbar::-webkit-scrollbar-thumb:hover {
  background: rgba(99, 102, 241, 0.5);
}

input[type="range"].slider-indigo::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: linear-gradient(135deg, #6366f1, #8b5cf6);
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(99, 102, 241, 0.4);
  transition: all 0.3s ease;
}

input[type="range"].slider-indigo::-webkit-slider-thumb:hover {
  transform: scale(1.2);
  box-shadow: 0 6px 16px rgba(99, 102, 241, 0.6);
}

input[type="range"].slider-indigo::-moz-range-thumb {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: linear-gradient(135deg, #6366f1, #8b5cf6);
  cursor: pointer;
  border: none;
  box-shadow: 0 4px 12px rgba(99, 102, 241, 0.4);
}

input[type="range"].slider-purple::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: linear-gradient(135deg, #8b5cf6, #ec4899);
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(139, 92, 246, 0.4);
  transition: all 0.3s ease;
}

input[type="range"].slider-purple::-webkit-slider-thumb:hover {
  transform: scale(1.2);
  box-shadow: 0 6px 16px rgba(139, 92, 246, 0.6);
}

input[type="range"].slider-purple::-moz-range-thumb {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: linear-gradient(135deg, #8b5cf6, #ec4899);
  cursor: pointer;
  border: none;
  box-shadow: 0 4px 12px rgba(139, 92, 246, 0.4);
}

input[type="range"].slider-orange::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: linear-gradient(135deg, #f97316, #ef4444);
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(249, 115, 22, 0.4);
  transition: all 0.3s ease;
}

input[type="range"].slider-orange::-webkit-slider-thumb:hover {
  transform: scale(1.2);
  box-shadow: 0 6px 16px rgba(249, 115, 22, 0.6);
}

input[type="range"].slider-orange::-moz-range-thumb {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: linear-gradient(135deg, #f97316, #ef4444);
  cursor: pointer;
  border: none;
  box-shadow: 0 4px 12px rgba(249, 115, 22, 0.4);
}

@keyframes shimmer {
  0% { background-position: -200% 0; }
  100% { background-position: 200% 0; }
}

.reader-text {
  animation: fadeIn 0.3s ease-out;
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useBooksStore } from '@/stores/books'
import { useReadingStore } from '@/stores/reading'
import { useSettingsStore } from '@/stores/settings'
import { Home, Menu, Settings, ChevronLeft, ChevronRight, X, Moon, Sun, Eye, Type } from 'lucide-vue-next'

const route = useRoute()
const router = useRouter()
const booksStore = useBooksStore()
const readingStore = useReadingStore()
const settingsStore = useSettingsStore()

const showMenuBar = ref(true)
const showBottomToolbar = ref(false)
const showSidebar = ref(false)
const showSettings = ref(false)
const contentRef = ref<HTMLElement | null>(null)
const sidebarRef = ref<HTMLElement | null>(null)
const hideTimeout = ref<ReturnType<typeof setTimeout> | null>(null)
const isJumping = ref(false)
const saveTimeout = ref<ReturnType<typeof setTimeout> | null>(null)

const currentBook = computed(() => booksStore.getBookById(route.params.id as string))

const readingStyle = computed(() => ({
  fontSize: `${settingsStore.reading.fontSize}px`,
  lineHeight: settingsStore.reading.lineHeight,
  fontFamily: settingsStore.reading.fontFamily
}))

// Insert invisible anchor spans at chapter boundaries for pixel-perfect scrolling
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
    const start = Math.min(ch.start, content.length) // clamp to loaded content
    if (start < lastEnd) continue // skip if anchor would be after content

    // Text between last chapter end and this chapter start
    if (start > lastEnd) {
      result += escapeHtml(content.substring(lastEnd, start))
    }
    // Anchor at chapter start
    result += `<span id="ch-anchor-${i}" class="ch-anchor"></span>`
    lastEnd = start
  }

  // Remaining content after last chapter anchor
  if (lastEnd < content.length) {
    result += escapeHtml(content.substring(lastEnd))
  }

  return result
})

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

onMounted(async () => {
  console.log('[Reader] electronAPI available:', !!window.electronAPI)
  try { window.electronAPI.openDevTools() } catch (_) {}

  const timeoutId = setTimeout(() => {
    if (readingStore.isLoading) {
      console.warn('[Reader] Load timeout, forcing error state')
      readingStore.error = '加载超时，请检查文件路径是否正确'
      readingStore.isLoading = false
    }
  }, 8000)

  await readingStore.loadBook(route.params.id as string)
  clearTimeout(timeoutId)

  // Restore saved progress
  if (currentBook.value && currentBook.value.progress > 0) {
    await readingStore.restoreProgress(currentBook.value.progress)
    await nextTick()
    // Find the chapter at this progress and jump via DOM anchor
    const pct = currentBook.value.progress
    const targetOffset = Math.round((pct / 100) * readingStore.totalLength)
    const chapters = currentBook.value.chapters
    if (chapters?.length) {
      let targetIdx = 0
      for (let i = chapters.length - 1; i >= 0; i--) {
        if (chapters[i].start <= targetOffset) {
          targetIdx = i
          break
        }
      }
      readingStore.currentChapterIndex = targetIdx
      await jumpToChapter(targetIdx)
    }
  }

  document.addEventListener('keydown', handleKeydown)
  document.addEventListener('mousemove', handleMouseMove)
})

// Auto-scroll sidebar to current chapter when opened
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
  document.removeEventListener('mousemove', handleMouseMove)
  if (hideTimeout.value) clearTimeout(hideTimeout.value)
  if (saveTimeout.value) clearTimeout(saveTimeout.value)
  saveProgress()
})

// Auto-save progress every 2s while scrolling
function scheduleSave() {
  if (saveTimeout.value) clearTimeout(saveTimeout.value)
  saveTimeout.value = setTimeout(saveProgress, 2000)
}

function saveProgress() {
  if (!currentBook.value || !readingStore.totalLength || !contentRef.value) return

  // Calculate real progress from DOM anchor positions
  const containerRect = contentRef.value.getBoundingClientRect()
  const midLine = containerRect.top + containerRect.height / 2
  let charOffset = 0

  if (currentBook.value.chapters?.length) {
    for (let i = currentBook.value.chapters.length - 1; i >= 0; i--) {
      const anchor = document.getElementById(`ch-anchor-${i}`)
      if (!anchor) continue
      if (anchor.getBoundingClientRect().top < midLine) {
        // Visible chapter = i, use its start offset as progress
        charOffset = currentBook.value.chapters[i].start
        // If there's a next chapter, interpolate position within this chapter
        if (i + 1 < currentBook.value.chapters.length) {
          const nextAnchor = document.getElementById(`ch-anchor-${i + 1}`)
          if (nextAnchor) {
            const chPixels = nextAnchor.getBoundingClientRect().top - anchor.getBoundingClientRect().top
            if (chPixels > 0) {
              const scrolled = midLine - anchor.getBoundingClientRect().top
              const ratio = Math.min(1, Math.max(0, scrolled / chPixels))
              const chLen = currentBook.value.chapters[i + 1].start - currentBook.value.chapters[i].start
              charOffset += Math.round(ratio * chLen)
            }
          }
        }
        break
      }
    }
  }

  if (charOffset <= 0) return
  const pct = Math.round((charOffset / readingStore.totalLength) * 100)
  booksStore.updateProgress(currentBook.value.id, Math.min(99, Math.max(1, pct)))
}

function handleKeydown(e: KeyboardEvent) {
  if (e.ctrlKey && e.shiftKey) {
    if (e.key.toLowerCase() === 'h') window.electronAPI.hideWindow()
    else if (e.key.toLowerCase() === 'c') cycleCamouflageMode()
  } else if (e.ctrlKey) {
    if (e.key === 'ArrowLeft') goToPrevChapter()
    else if (e.key === 'ArrowRight') goToNextChapter()
  } else {
    if (e.key === 'ArrowUp' && contentRef.value) contentRef.value.scrollTop -= 100
    else if (e.key === 'ArrowDown' && contentRef.value) contentRef.value.scrollTop += 100
    else if (e.key === 'Escape') showMenuBar.value = !showMenuBar.value
  }
}

function handleMouseMove(e: MouseEvent) {
  const t = e.target as HTMLElement
  if (t.closest('.sidebar') || t.closest('.settings-panel')) return
  showBottomToolbar.value = e.clientY > window.innerHeight - 60
  if (settingsStore.stealth.autoHideToolbar) {
    if (hideTimeout.value) clearTimeout(hideTimeout.value)
    hideTimeout.value = setTimeout(() => { showBottomToolbar.value = false }, 3000)
  }
}

function handleScroll() {
  if (!contentRef.value || isJumping.value) return
  const el = contentRef.value
  readingStore.updateProgress(el.scrollTop, el.scrollHeight, el.clientHeight)

  // Auto-save progress
  scheduleSave()

  // Find current chapter from DOM anchor positions
  updateChapterFromDom(el)

  // When near bottom, load next chunk
  if (readingStore.hasMoreContent && !readingStore.isLoadingMore) {
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 800
    if (nearBottom) {
      readingStore.loadNextChunk()
    }
  }
}

function updateChapterFromDom(container: HTMLElement) {
  if (!currentBook.value?.chapters?.length) return
  const containerRect = container.getBoundingClientRect()
  const midLine = containerRect.top + containerRect.height / 2
  let bestIndex = 0
  for (let i = 0; i < currentBook.value.chapters.length; i++) {
    const anchor = document.getElementById(`ch-anchor-${i}`)
    if (!anchor) continue
    if (anchor.getBoundingClientRect().top < midLine) {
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

  // Batch-load content up to this chapter's start position (1-2 IPC calls max)
  await readingStore.loadUpToPosition(ch.start)
  await nextTick()

  // Scroll to the anchor element directly
  const anchor = document.getElementById(anchorId)
  if (anchor) {
    anchor.scrollIntoView(true)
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
</script>

<template>
  <div
    :class="[
      'h-full w-full flex flex-col overflow-hidden',
      settingsStore.reading.theme === 'dark' ? 'bg-dark-bg text-dark-text' : '',
      settingsStore.reading.theme === 'eye' ? 'bg-eye-green' : '',
      settingsStore.reading.theme === 'cream' ? 'bg-cream' : '',
      settingsStore.reading.theme === 'white' ? 'bg-white' : '',
      settingsStore.stealth.camouflageMode === 'word' ? 'camouflage-word' : '',
      settingsStore.stealth.camouflageMode === 'excel' ? 'camouflage-excel' : '',
      settingsStore.stealth.camouflageMode === 'code' ? 'camouflage-code' : ''
    ]"
  >
    <!-- ======== Menu Bar ======== -->
    <div
      :class="[
        'h-10 flex items-center justify-between border-b flex-shrink-0',
        settingsStore.reading.theme === 'dark' ? 'bg-gray-800 border-gray-700' : 'bg-gray-100 border-gray-200',
        showMenuBar ? '' : 'hidden'
      ]"
    >
      <div class="flex items-center gap-4 pl-4">
        <button @click="goBack" class="p-1.5 rounded hover:bg-gray-300 transition-colors" title="返回书架">
          <Home :size="18" />
        </button>
        <button @click="showSidebar = !showSidebar" class="p-1.5 rounded hover:bg-gray-300 transition-colors" title="目录">
          <Menu :size="18" />
        </button>
        <span class="text-sm font-medium truncate max-w-xs">
          {{ currentBook?.title || '未知书名' }}
        </span>
      </div>
      <div class="flex items-center gap-2 pr-4">
        <button @click="toggleTheme" class="p-1.5 rounded hover:bg-gray-300 transition-colors">
          <Moon v-if="settingsStore.reading.theme !== 'dark'" :size="18" />
          <Sun v-else :size="18" />
        </button>
        <button @click="showSettings = !showSettings" class="p-1.5 rounded hover:bg-gray-300 transition-colors" title="设置">
          <Settings :size="18" />
        </button>
      </div>
    </div>

    <!-- ======== Main Content ======== -->
    <div class="flex-1 flex overflow-hidden relative">
      <!-- Sidebar -->
      <div
        ref="sidebarRef"
        :class="[
          'w-64 border-r overflow-auto transition-transform duration-300 absolute left-0 top-0 bottom-0 z-20',
          settingsStore.reading.theme === 'dark' ? 'bg-gray-800 border-gray-700' : 'bg-gray-50 border-gray-200',
          showSidebar ? 'translate-x-0' : '-translate-x-full'
        ]"
        @click.stop
      >
        <div class="p-4">
          <div class="flex items-center justify-between mb-3">
            <h3 class="font-medium">目录</h3>
            <button @click="showSidebar = false" class="p-1 rounded hover:bg-gray-300"><X :size="16" /></button>
          </div>
          <div class="space-y-1">
            <div
              v-for="(ch, i) in currentBook?.chapters" :key="ch.id"
              :class="['px-3 py-2 rounded cursor-pointer text-sm transition-colors',
                i === readingStore.currentChapterIndex ? 'bg-blue-500 text-white chapter-active' :
                settingsStore.reading.theme === 'dark' ? 'hover:bg-gray-700' : 'hover:bg-gray-200']"
              @click="showSidebar = false; readingStore.currentChapterIndex = i; jumpToChapter(i)"
            >
              {{ ch.title }}
            </div>
            <div v-if="!currentBook?.chapters?.length" class="text-gray-500 text-sm">暂无目录</div>
          </div>
        </div>
      </div>

      <!-- Reader Area -->
      <div class="flex-1 overflow-auto" ref="contentRef" @scroll="handleScroll">
        <!-- Loading -->
        <div v-if="readingStore.isLoading" class="h-full flex flex-col items-center justify-center gap-3">
          <div class="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <p class="text-gray-500">正在读取文件...</p>
        </div>
        <!-- Error -->
        <div v-else-if="readingStore.error" class="h-full flex flex-col items-center justify-center gap-3 p-8">
          <div class="text-red-500 text-lg font-medium">加载失败</div>
          <p class="text-gray-600 text-sm">{{ readingStore.error }}</p>
          <button @click="goBack" class="mt-2 px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600">返回书架</button>
        </div>
        <!-- Empty -->
        <div v-else-if="!readingStore.content" class="h-full flex flex-col items-center justify-center gap-3">
          <p class="text-lg font-medium text-gray-500">暂无内容</p>
          <button @click="goBack" class="mt-2 px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600">返回书架</button>
        </div>
        <!-- Content with anchors -->
        <div v-else class="p-8 md:p-16 lg:p-24 min-h-full">
          <div class="reader-text whitespace-pre-wrap break-words" :style="readingStyle" v-html="contentHtml" />
          <!-- Loading more indicator -->
          <div v-if="readingStore.isLoadingMore" class="flex items-center justify-center py-8">
            <div class="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
            <span class="ml-2 text-sm text-gray-500">加载更多内容...</span>
          </div>
          <div v-else-if="!readingStore.hasMoreContent" class="text-center py-8 text-sm text-gray-400">
            — 已到底部 —
          </div>
        </div>
      </div>

      <!-- Settings Panel -->
      <div
        :class="[
          'w-72 border-l overflow-auto transition-transform duration-300 absolute right-0 top-0 bottom-0 z-20',
          settingsStore.reading.theme === 'dark' ? 'bg-gray-800 border-gray-700' : 'bg-gray-50 border-gray-200',
          showSettings ? 'translate-x-0' : 'translate-x-full'
        ]"
        @click.stop
      >
        <div class="p-4">
          <div class="flex items-center justify-between mb-4">
            <h3 class="font-medium">阅读设置</h3>
            <button @click="showSettings = false" class="p-1 rounded hover:bg-gray-300"><X :size="16" /></button>
          </div>
          <div class="space-y-6 text-sm">
            <!-- Font Size -->
            <div>
              <div class="flex justify-between mb-2"><span>字体大小</span><span class="font-medium">{{ settingsStore.reading.fontSize }}px</span></div>
              <div class="flex items-center gap-2">
                <button @click="adjustFontSize(-1)" class="w-7 h-7 flex items-center justify-center rounded bg-gray-200">-</button>
                <input type="range" :value="settingsStore.reading.fontSize" min="12" max="32" @input="(e:any) => settingsStore.setFontSize(Number(e.target.value))" class="flex-1" />
                <button @click="adjustFontSize(1)" class="w-7 h-7 flex items-center justify-center rounded bg-gray-200">+</button>
              </div>
            </div>
            <!-- Line Height -->
            <div>
              <div class="flex justify-between mb-2"><span>行间距</span><span class="font-medium">{{ settingsStore.reading.lineHeight }}</span></div>
              <div class="flex items-center gap-2">
                <button @click="adjustLineHeight(-0.1)" class="w-7 h-7 flex items-center justify-center rounded bg-gray-200">-</button>
                <input type="range" :value="settingsStore.reading.lineHeight" min="1.2" max="3" step="0.1" @input="(e:any) => settingsStore.setLineHeight(Number(e.target.value))" class="flex-1" />
                <button @click="adjustLineHeight(0.1)" class="w-7 h-7 flex items-center justify-center rounded bg-gray-200">+</button>
              </div>
            </div>
            <!-- Theme -->
            <div>
              <span class="mb-2 block">主题</span>
              <div class="grid grid-cols-2 gap-2">
                <button :class="['px-3 py-2 rounded', settingsStore.reading.theme === 'white' ? 'bg-blue-500 text-white' : 'bg-gray-200']" @click="settingsStore.setTheme('white')">白色</button>
                <button :class="['px-3 py-2 rounded', settingsStore.reading.theme === 'cream' ? 'bg-blue-500 text-white' : 'bg-gray-200']" @click="settingsStore.setTheme('cream')">米色</button>
                <button :class="['px-3 py-2 rounded', settingsStore.reading.theme === 'dark' ? 'bg-blue-500 text-white' : 'bg-gray-200']" @click="settingsStore.setTheme('dark')">深色</button>
                <button :class="['px-3 py-2 rounded', settingsStore.reading.theme === 'eye' ? 'bg-blue-500 text-white' : 'bg-gray-200']" @click="settingsStore.setTheme('eye')">护眼</button>
              </div>
            </div>
            <!-- Stealth -->
            <div class="border-t pt-4">
              <h4 class="font-medium mb-3">隐蔽设置</h4>
              <div>
                <div class="flex justify-between mb-2"><span>透明度</span><span class="font-medium">{{ settingsStore.stealth.opacity }}%</span></div>
                <div class="flex items-center gap-2">
                  <button @click="adjustOpacity(-10)" class="w-7 h-7 flex items-center justify-center rounded bg-gray-200">-</button>
                  <input type="range" :value="settingsStore.stealth.opacity" min="10" max="100" @input="(e:any) => settingsStore.setOpacity(Number(e.target.value))" class="flex-1" />
                  <button @click="adjustOpacity(10)" class="w-7 h-7 flex items-center justify-center rounded bg-gray-200">+</button>
                </div>
              </div>
              <div class="mt-4">
                <span class="mb-2 block">伪装模式</span>
                <div class="grid grid-cols-2 gap-2">
                  <button :class="['px-3 py-2 rounded', settingsStore.stealth.camouflageMode === 'normal' ? 'bg-blue-500 text-white' : 'bg-gray-200']" @click="settingsStore.setCamouflageMode('normal')">正常</button>
                  <button :class="['px-3 py-2 rounded', settingsStore.stealth.camouflageMode === 'word' ? 'bg-blue-500 text-white' : 'bg-gray-200']" @click="settingsStore.setCamouflageMode('word')">Word</button>
                  <button :class="['px-3 py-2 rounded', settingsStore.stealth.camouflageMode === 'excel' ? 'bg-blue-500 text-white' : 'bg-gray-200']" @click="settingsStore.setCamouflageMode('excel')">Excel</button>
                  <button :class="['px-3 py-2 rounded', settingsStore.stealth.camouflageMode === 'code' ? 'bg-blue-500 text-white' : 'bg-gray-200']" @click="settingsStore.setCamouflageMode('code')">代码</button>
                </div>
              </div>
              <div class="mt-4 space-y-2">
                <label class="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" :checked="settingsStore.stealth.hideOnBlur" @change="settingsStore.toggleHideOnBlur" class="rounded" />
                  <span>失去焦点时隐藏</span>
                </label>
                <label class="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" :checked="settingsStore.stealth.autoHideToolbar" @change="settingsStore.toggleAutoHideToolbar" class="rounded" />
                  <span>自动隐藏工具栏</span>
                </label>
              </div>
            </div>
            <!-- Shortcuts -->
            <div class="border-t pt-4">
              <h4 class="font-medium mb-2">快捷键</h4>
              <div class="text-xs text-gray-500 space-y-1">
                <p>Ctrl+Shift+H - 隐藏/显示窗口</p>
                <p>Ctrl+Shift+C - 切换伪装模式</p>
                <p>方向键 - 滚动</p>
                <p>Esc - 隐藏菜单栏</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Bottom Toolbar -->
    <div
      :class="[
        'h-10 flex items-center justify-between px-4 border-t flex-shrink-0 transition-all duration-300',
        settingsStore.reading.theme === 'dark' ? 'bg-gray-800 border-gray-700' : 'bg-gray-100 border-gray-200',
        showBottomToolbar ? '' : 'hidden'
      ]"
    >
      <div class="flex items-center gap-4">
        <button @click="goToPrevChapter" :disabled="!currentBook?.chapters?.length || readingStore.currentChapterIndex === 0"
          :class="['p-1.5 rounded', (!currentBook?.chapters?.length || readingStore.currentChapterIndex === 0) ? 'text-gray-400 cursor-not-allowed' : 'hover:bg-gray-300']">
          <ChevronLeft :size="20" />
        </button>
        <button @click="goToNextChapter" :disabled="!currentBook?.chapters?.length || readingStore.currentChapterIndex === (currentBook?.chapters?.length || 1) - 1"
          :class="['p-1.5 rounded', (!currentBook?.chapters?.length || readingStore.currentChapterIndex === (currentBook?.chapters?.length || 1) - 1) ? 'text-gray-400 cursor-not-allowed' : 'hover:bg-gray-300']">
          <ChevronRight :size="20" />
        </button>
        <span class="text-sm text-gray-500">{{ readingStore.currentChapterIndex + 1 }} / {{ currentBook?.chapters?.length || 1 }}</span>
      </div>
      <div class="flex items-center gap-4">
        <input type="range" :value="readingStore.currentProgress" min="0" max="100"
          @input="(e:any) => { const p = Number(e.target.value); if (contentRef.value) contentRef.value.scrollTop = (p / 100) * contentRef.value.scrollHeight }"
          class="w-32" />
        <span class="text-sm w-12 text-right">{{ readingStore.currentProgress }}%</span>
        <span class="text-xs text-gray-500">上次: {{ currentBook ? formatTime(currentBook.lastReadAt) : '-' }}</span>
      </div>
    </div>

    <!-- Overlays -->
    <div v-if="showSidebar" class="absolute inset-0 bg-black/30 z-10" @click="showSidebar = false" />
    <div v-if="showSettings" class="absolute inset-0 bg-black/30 z-10" @click="showSettings = false" />
  </div>
</template>

<style scoped>
.camouflage-word { background-color: #ffffff !important; color: #000000 !important; }
.camouflage-excel { background-color: #ffffff !important; color: #000000 !important; background-image: linear-gradient(to right, #e5e7eb 1px, transparent 1px), linear-gradient(to bottom, #e5e7eb 1px, transparent 1px); background-size: 20px 20px; }
.camouflage-code { background-color: #1e1e1e !important; color: #d4d4d4 !important; font-family: 'Consolas', monospace !important; }
.camouflage-code .reader-text { font-family: 'Consolas', monospace !important; color: #4ec9b0 !important; }
/* Invisible anchor markers for chapter navigation */
:deep(.ch-anchor) { display: block; height: 0; }
</style>
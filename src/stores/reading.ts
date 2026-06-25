import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useBooksStore } from './books'

const CHUNK_SIZE = 100000 // 100K chars per chunk (~200KB)
const INITIAL_CHUNKS = 3   // Load 3 chunks upfront (~300K chars)

export const useReadingStore = defineStore('reading', () => {
  const currentBookId = ref<string>('')
  const content = ref<string>('')
  const currentChapterIndex = ref(0)
  const scrollPosition = ref(0)
  const isLoading = ref(false)
  const isLoadingMore = ref(false)
  const error = ref<string | null>(null)

  // Chunked reading state
  const totalLength = ref(0)
  let loadedUpToOffset = 0
  let bookFilePath = ''

  // Progress saved as character offset percentage (0~100)
  const savedCharOffset = ref(0)
  const currentProgress = computed(() => {
    if (!totalLength.value) return 0
    const charPct = Math.round((savedCharOffset.value / totalLength.value) * 100)
    return Math.min(100, Math.max(0, charPct))
  })

  const hasMoreContent = computed(() => {
    return loadedUpToOffset < totalLength.value
  })

  // Update the saved char offset from current scroll position
  function updateProgress(scrollTop: number, scrollHeight: number, clientHeight: number) {
    const maxScroll = Math.max(1, scrollHeight - clientHeight)
    const ratio = Math.min(1, scrollTop / maxScroll)
    savedCharOffset.value = Math.round(ratio * totalLength.value)
    scrollPosition.value = scrollTop
  }

  async function loadBook(bookId: string) {
    const booksStore = useBooksStore()
    const book = booksStore.getBookById(bookId)

    currentBookId.value = bookId
    content.value = ''
    error.value = null
    isLoading.value = true
    isLoadingMore.value = false
    totalLength.value = 0
    loadedUpToOffset = 0
    bookFilePath = ''
    savedCharOffset.value = 0
    scrollPosition.value = 0

    if (!book) {
      console.error('[Reader] Book not found:', bookId)
      error.value = '未找到书籍信息'
      isLoading.value = false
      return
    }

    try {
      console.log('[Reader] Loading book:', book.title, 'type:', book.type, 'path:', book.path)
      if (book.type === 'txt') {
        await loadTxtChunked(book.path)
      } else if (book.type === 'epub') {
        await loadEpubChunked(book.path)
      } else {
        error.value = '不支持的文件类型'
      }
    } catch (e: any) {
      console.error('[Reader] Failed to load book:', e)
      error.value = `加载失败: ${e.message || '未知错误'}`
    } finally {
      isLoading.value = false
    }
  }

  // Restore to a saved progress percentage (0~100) and update current chapter
  async function restoreProgress(pct: number) {
    if (!totalLength.value || !pct) return
    const targetOffset = Math.round((pct / 100) * totalLength.value)
    await loadUpToPosition(targetOffset)

    // Find which chapter this offset falls into
    const booksStore = useBooksStore()
    const book = booksStore.getBookById(currentBookId.value)
    if (book?.chapters?.length) {
      for (let i = book.chapters.length - 1; i >= 0; i--) {
        if (book.chapters[i].start <= targetOffset) {
          currentChapterIndex.value = i
          break
        }
      }
    }
  }

  async function loadTxtChunked(filePath: string) {
    const info = await window.electronAPI.txtOpen(filePath)
    totalLength.value = info.totalLength
    bookFilePath = filePath
    console.log('[Reader] TXT opened, total length:', totalLength.value)

    // Load initial chunks
    let initialContent = ''
    const chunksToLoad = Math.min(INITIAL_CHUNKS, Math.ceil(totalLength.value / CHUNK_SIZE))
    for (let i = 0; i < chunksToLoad; i++) {
      const chunk = await window.electronAPI.txtReadChunk(filePath, i * CHUNK_SIZE, CHUNK_SIZE)
      initialContent += chunk
    }
    loadedUpToOffset = chunksToLoad * CHUNK_SIZE
    content.value = initialContent
    console.log('[Reader] Initial chunks loaded:', chunksToLoad, 'chars:', initialContent.length)
  }

  async function loadNextChunk(): Promise<boolean> {
    if (isLoadingMore.value || loadedUpToOffset >= totalLength.value || !bookFilePath) return false

    isLoadingMore.value = true
    try {
      const chunk = await window.electronAPI.txtReadChunk(bookFilePath, loadedUpToOffset, CHUNK_SIZE)
      if (!chunk) return false
      content.value += chunk
      loadedUpToOffset += CHUNK_SIZE
      console.log('[Reader] Loaded next chunk, total loaded:', content.value.length, '/', totalLength.value)
      return true
    } catch (e: any) {
      console.error('[Reader] Failed to load chunk:', e)
      return false
    } finally {
      isLoadingMore.value = false
    }
  }

  // Load content up to a specific character offset in one batch
  async function loadUpToPosition(targetOffset: number): Promise<void> {
    if (!bookFilePath || loadedUpToOffset >= targetOffset) return
    // If content is fully loaded (EPUB), no need to read chunks
    if (loadedUpToOffset >= totalLength.value) return

    const need = targetOffset - loadedUpToOffset
    const readSize = Math.min(need, CHUNK_SIZE * 20) // up to 2MB per IPC call
    isLoadingMore.value = true
    try {
      const batch = await window.electronAPI.txtReadChunk(bookFilePath, loadedUpToOffset, readSize)
      if (batch) {
        content.value += batch
        loadedUpToOffset += batch.length
        if (loadedUpToOffset < targetOffset) {
          const batch2 = await window.electronAPI.txtReadChunk(bookFilePath, loadedUpToOffset, targetOffset - loadedUpToOffset)
          if (batch2) {
            content.value += batch2
            loadedUpToOffset += batch2.length
          }
        }
      }
    } catch (e: any) {
      console.error('[Reader] Failed to load up to position:', e)
    } finally {
      isLoadingMore.value = false
    }
  }

  async function loadEpubChunked(filePath: string) {
    const JSZip = await import('jszip')
    const base64Data = await window.electronAPI.readFileBase64(filePath)
    const binaryStr = atob(base64Data)
    const bytes = new Uint8Array(binaryStr.length)
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i)
    }
    bookFilePath = filePath
    const zip = await JSZip.loadAsync(bytes)

    const contentFile = Object.keys(zip.files).find(
      name => name.includes('content.opf') || name.endsWith('.opf')
    )
    if (!contentFile) {
      error.value = '无法解析EPUB内容（未找到content.opf）'
      return
    }

    const contentXml = await zip.file(contentFile)?.async('string') || ''
    const parser = new DOMParser()
    const xmlDoc = parser.parseFromString(contentXml, 'application/xml')

    const spineItems = xmlDoc.querySelectorAll('spine itemref')
    const basePath = contentFile.substring(0, contentFile.lastIndexOf('/') + 1)

    let fullContent = ''
    for (const item of spineItems) {
      const idref = item.getAttribute('idref')
      if (!idref) continue
      const itemElement = xmlDoc.querySelector(`item[id="${idref}"]`)
      const href = itemElement?.getAttribute('href')
      if (!href) continue
      const chapterPath = basePath + href
      const chapterContent = await zip.file(chapterPath)?.async('string') || ''
      const chapterDoc = parser.parseFromString(chapterContent, 'text/html')
      fullContent += chapterDoc.body?.textContent || ''
    }

    content.value = fullContent || 'EPUB内容为空'
    totalLength.value = fullContent.length
    loadedUpToOffset = totalLength.value
    console.log('[Reader] EPUB loaded, length:', fullContent.length)
  }

  function setScrollPosition(position: number) {
    scrollPosition.value = position
  }

  function reset() {
    if (bookFilePath) {
      window.electronAPI.txtClose(bookFilePath).catch(() => {})
    }
    currentBookId.value = ''
    content.value = ''
    currentChapterIndex.value = 0
    scrollPosition.value = 0
    error.value = null
    isLoading.value = false
    isLoadingMore.value = false
    totalLength.value = 0
    loadedUpToOffset = 0
    bookFilePath = ''
    savedCharOffset.value = 0
  }

  return {
    currentBookId,
    content,
    currentChapterIndex,
    scrollPosition,
    isLoading,
    isLoadingMore,
    error,
    currentProgress,
    hasMoreContent,
    totalLength,
    loadBook,
    restoreProgress,
    loadNextChunk,
    loadUpToPosition,
    updateProgress,
    setScrollPosition,
    reset
  }
})

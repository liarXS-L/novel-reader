import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useBooksStore, type ReadingProgress } from './books'

const CHUNK_SIZE = 100000
const INITIAL_CHUNKS = 3
const CONTEXT_FINGERPRINT_LENGTH = 20

export const useReadingStore = defineStore('reading', () => {
  const currentBookId = ref<string>('')
  const content = ref<string>('')
  const currentChapterIndex = ref(0)
  const scrollPosition = ref(0)
  const isLoading = ref(false)
  const isLoadingMore = ref(false)
  const error = ref<string | null>(null)
  const restoreMessage = ref<string>('')

  const totalLength = ref(0)
  let loadedUpToOffset = 0
  let bookFilePath = ''

  const savedCharOffset = ref(0)
  const currentProgress = computed(() => {
    if (!totalLength.value) return 0
    const charPct = Math.round((savedCharOffset.value / totalLength.value) * 100)
    return Math.min(100, Math.max(0, charPct))
  })

  const hasMoreContent = computed(() => {
    return loadedUpToOffset < totalLength.value
  })

  function updateProgress(scrollTop: number, scrollHeight: number, clientHeight: number) {
    const maxScroll = Math.max(1, scrollHeight - clientHeight)
    const ratio = Math.min(1, scrollTop / maxScroll)
    // Use loaded content length because scrollHeight reflects only loaded content
    // This ensures savedCharOffset accurately represents position within the file
    savedCharOffset.value = Math.round(ratio * content.value.length)
    scrollPosition.value = scrollTop
  }

  function hashString(str: string): string {
    let hash = 0
    for (let i = 0; i < Math.min(str.length, 50); i++) {
      hash = ((hash << 5) - hash + str.charCodeAt(i))
      hash |= 0
    }
    return hash.toString(36)
  }

  function getContextFingerprint(charOffset: number, text: string): string {
    const start = Math.max(0, charOffset - CONTEXT_FINGERPRINT_LENGTH)
    const end = Math.min(text.length, charOffset + CONTEXT_FINGERPRINT_LENGTH)
    return text.substring(start, end)
  }

  function findParagraphIndex(charOffset: number, text: string): { index: number; offsetInParagraph: number; hash: string } {
    let paraIndex = 0
    let paraStart = 0
    let lastParaStart = 0

    for (let i = 0; i < text.length && i < charOffset; i++) {
      if (text[i] === '\n') {
        paraIndex++
        paraStart = i + 1
        if (paraStart <= charOffset) {
          lastParaStart = paraStart
        } else {
          break
        }
      }
    }

    const offsetInPara = Math.max(0, charOffset - lastParaStart)

    const paraEnd = text.indexOf('\n', lastParaStart)
    const paraText = paraEnd >= 0 ? text.substring(lastParaStart, paraEnd) : text.substring(lastParaStart)
    const paraHash = hashString(paraText.trim().substring(0, 50))

    return { index: paraIndex, offsetInParagraph: offsetInPara, hash: paraHash }
  }

  function buildReadingProgress(): ReadingProgress | null {
    const booksStore = useBooksStore()
    const book = booksStore.getBookById(currentBookId.value)
    if (!book || !content.value || savedCharOffset.value <= 0) return null

    const chapters = book.chapters || []
    let chapterIndex = 0
    for (let i = chapters.length - 1; i >= 0; i--) {
      if (chapters[i].start <= savedCharOffset.value) {
        chapterIndex = i
        break
      }
    }

    const chapter = chapters[chapterIndex]
    const offsetInChapter = chapter ? savedCharOffset.value - chapter.start : savedCharOffset.value

    const paraInfo = findParagraphIndex(savedCharOffset.value, content.value)

    return {
      chapterTitle: chapter?.title || '',
      chapterStartOffset: chapter?.start || 0,
      offsetInChapter,
      paragraphIndex: paraInfo.index,
      paragraphHash: paraInfo.hash,
      offsetInParagraph: paraInfo.offsetInParagraph,
      contextFingerprint: getContextFingerprint(savedCharOffset.value, content.value),
      totalPercent: currentProgress.value,
      charOffset: savedCharOffset.value
    }
  }

  function findOffsetByParagraphHash(paragraphHash: string, text: string, startOffset: number): number {
    let paraIndex = 0
    let paraStart = 0

    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\n') {
        const paraEnd = i
        const paraText = text.substring(paraStart, paraEnd).trim()
        if (paraText.length > 10) {
          const hash = hashString(paraText.substring(0, 50))
          if (hash === paragraphHash) {
            return paraStart
          }
        }
        paraIndex++
        paraStart = i + 1
      }
    }

    return -1
  }

  function findOffsetByFingerprint(fingerprint: string, text: string): number {
    if (!fingerprint || fingerprint.length < 10) return -1
    const idx = text.indexOf(fingerprint)
    if (idx >= 0) {
      return idx + Math.floor(fingerprint.length / 2)
    }
    return -1
  }

  function findOffsetByChapterTitle(chapterTitle: string, text: string): number {
    if (!chapterTitle) return -1
    const idx = text.indexOf(chapterTitle)
    return idx
  }

  async function restoreFromReadingProgress(rp: ReadingProgress): Promise<boolean> {
    if (!totalLength.value || !rp) return false

    const booksStore = useBooksStore()
    const book = booksStore.getBookById(currentBookId.value)
    if (!book) return false

    let targetOffset = rp.charOffset || 0
    let method = 'charOffset'

    const chapters = book.chapters || []
    let chapterMatch = false

    if (rp.chapterTitle && chapters.length > 0) {
      const matchedChapter = chapters.find(ch => ch.title === rp.chapterTitle)
      if (matchedChapter) {
        chapterMatch = true
        targetOffset = matchedChapter.start + rp.offsetInChapter
        method = 'chapterTitle'
      }
    }

    await loadUpToPosition(targetOffset + 5000)

    if (loadedUpToOffset < targetOffset + 1000) {
      targetOffset = Math.min(targetOffset, loadedUpToOffset - 100)
    }

    if (rp.contextFingerprint && content.value.length > targetOffset + 100) {
      const checkStart = Math.max(0, targetOffset - 200)
      const checkEnd = Math.min(content.value.length, targetOffset + 200)
      const checkText = content.value.substring(checkStart, checkEnd)
      const fingerprintIdx = checkText.indexOf(rp.contextFingerprint)

      if (fingerprintIdx >= 0) {
        targetOffset = checkStart + fingerprintIdx + Math.floor(rp.contextFingerprint.length / 2)
        method = 'fingerprintVerified'
        restoreMessage.value = ''
      } else {
        const foundOffset = findOffsetByFingerprint(rp.contextFingerprint, content.value)
        if (foundOffset >= 0) {
          targetOffset = foundOffset
          method = 'fingerprintSearch'
          restoreMessage.value = '检测到文件内容变化，已为您重新定位阅读位置'
        } else if (rp.paragraphHash) {
          const paraOffset = findOffsetByParagraphHash(rp.paragraphHash, content.value, targetOffset)
          if (paraOffset >= 0) {
            targetOffset = paraOffset + rp.offsetInParagraph
            method = 'paragraphHash'
            restoreMessage.value = '检测到文件内容变化，已为您重新定位阅读位置'
          } else if (chapterMatch) {
            targetOffset = chapters.find(ch => ch.title === rp.chapterTitle)?.start || 0
            method = 'chapterFallback'
            restoreMessage.value = '检测到文件内容变化，已为您跳转至对应章节开头'
          }
        }
      }
    }

    targetOffset = Math.max(0, Math.min(targetOffset, totalLength.value - 100))
    savedCharOffset.value = targetOffset

    console.log('[Reader] Restore method:', method, 'targetOffset:', targetOffset)

    if (chapters.length) {
      for (let i = chapters.length - 1; i >= 0; i--) {
        if (chapters[i].start <= targetOffset) {
          currentChapterIndex.value = i
          break
        }
      }
    }

    return true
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
    restoreMessage.value = ''
    currentChapterIndex.value = 0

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

  async function restoreProgress(pct: number): Promise<void> {
    const booksStore = useBooksStore()
    const book = booksStore.getBookById(currentBookId.value)

    if (book?.readingProgress && book.readingProgress.charOffset > 0) {
      const success = await restoreFromReadingProgress(book.readingProgress)
      if (success) return
    }

    if (!totalLength.value || !pct) return
    const targetOffset = Math.round((pct / 100) * totalLength.value)
    savedCharOffset.value = targetOffset
    await loadUpToPosition(targetOffset)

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

    let initialContent = ''
    const chunksToLoad = Math.min(INITIAL_CHUNKS, Math.ceil(totalLength.value / CHUNK_SIZE))
    for (let i = 0; i < chunksToLoad; i++) {
      const chunk = await window.electronAPI.txtReadChunk(filePath, i * CHUNK_SIZE, CHUNK_SIZE)
      initialContent += chunk
    }
    loadedUpToOffset = initialContent.length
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
      loadedUpToOffset += chunk.length
      console.log('[Reader] Loaded next chunk, total loaded:', content.value.length, '/', totalLength.value)
      return true
    } catch (e: any) {
      console.error('[Reader] Failed to load chunk:', e)
      return false
    } finally {
      isLoadingMore.value = false
    }
  }

  async function loadUpToPosition(targetOffset: number): Promise<void> {
    if (!bookFilePath || loadedUpToOffset >= targetOffset) return
    if (loadedUpToOffset >= totalLength.value) return

    const need = targetOffset - loadedUpToOffset
    const readSize = Math.min(need, CHUNK_SIZE * 20)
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
    restoreMessage.value = ''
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
    savedCharOffset,
    restoreMessage,
    loadBook,
    restoreProgress,
    loadNextChunk,
    loadUpToPosition,
    updateProgress,
    buildReadingProgress,
    setScrollPosition,
    reset
  }
})

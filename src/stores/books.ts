import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface Chapter {
  id: string
  title: string
  start: number
  end: number
}

export interface ReadingProgress {
  chapterTitle: string
  chapterStartOffset: number
  offsetInChapter: number
  paragraphIndex: number
  paragraphHash: string
  offsetInParagraph: number
  contextFingerprint: string
  totalPercent: number
  charOffset: number
}

export interface Book {
  id: string
  title: string
  author: string
  path: string
  type: 'txt' | 'epub'
  cover: string
  progress: number
  readingProgress?: ReadingProgress
  lastReadAt: string
  addedAt: string
  chapters?: Chapter[]
}

export const useBooksStore = defineStore('books', () => {
  const books = ref<Book[]>([])
  const searchQuery = ref('')
  const filterType = ref<'all' | 'txt' | 'epub'>('all')

  async function loadBooks() {
    const data = await window.electronAPI.loadLibrary()
    books.value = data.books || []
  }

  async function addBooks(filePaths: string[]) {
    const newBooks: Book[] = []
    for (const filePath of filePaths) {
      const ext = filePath.split('.').pop()?.toLowerCase()
      if (ext !== 'txt' && ext !== 'epub') continue

      const existingBook = books.value.find(b => b.path === filePath)
      if (existingBook) continue

      const title = filePath.split(/[\\/]/).pop()?.replace(/\.(txt|epub)$/i, '') || '未知书名'
      const book: Book = {
        id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        title,
        author: '',
        path: filePath,
        type: ext === 'epub' ? 'epub' : 'txt',
        cover: '',
        progress: 0,
        lastReadAt: new Date().toISOString(),
        addedAt: new Date().toISOString()
      }

      if (ext === 'epub') {
        book.cover = await extractEpubCover(filePath)
        book.chapters = await extractEpubChapters(filePath)
      } else {
        book.chapters = await extractTxtChapters(filePath)
        book.cover = getDefaultCover()
      }

      newBooks.push(book)
    }

    books.value = [...newBooks, ...books.value]
    await saveBooks()
    return newBooks
  }

  async function deleteBook(id: string) {
    books.value = books.value.filter(b => b.id !== id)
    await saveBooks()
  }

  async function updateProgress(id: string, progress: number, readingProgress?: ReadingProgress) {
    const book = books.value.find(b => b.id === id)
    if (book) {
      book.progress = progress
      if (readingProgress) {
        book.readingProgress = readingProgress
      }
      book.lastReadAt = new Date().toISOString()
      await saveBooks()
    }
  }

  async function saveBooks() {
    try {
      // JSON-serialize to strip any non-cloneable values before IPC
      await window.electronAPI.saveLibrary(JSON.parse(JSON.stringify({ books: books.value })))
    } catch (e) {
      console.error('[Books] saveBooks failed:', e)
    }
  }

  function getBookById(id: string): Book | undefined {
    return books.value.find(b => b.id === id)
  }

  const filteredBooks = () => {
    return books.value.filter(book => {
      const matchesSearch = book.title.toLowerCase().includes(searchQuery.value.toLowerCase())
      const matchesType = filterType.value === 'all' || book.type === filterType.value
      return matchesSearch && matchesType
    })
  }

  return {
    books,
    searchQuery,
    filterType,
    loadBooks,
    addBooks,
    deleteBook,
    updateProgress,
    getBookById,
    filteredBooks
  }
})

async function extractEpubCover(_filePath: string): Promise<string> {
  return getDefaultCover()
}

async function extractEpubChapters(_filePath: string): Promise<Chapter[]> {
  return []
}

async function extractTxtChapters(filePath: string): Promise<Chapter[]> {
  try {
    const info = await window.electronAPI.txtOpen(filePath)
    const totalLen = info.totalLength
    const rawChapters = await window.electronAPI.txtScanChapters(filePath)
    window.electronAPI.txtClose(filePath)

    if (!rawChapters || rawChapters.length === 0) {
      return [{ id: 'chapter-0', title: '全文', start: 0, end: totalLen }]
    }

    return rawChapters.map((ch: { title: string; offset: number }, i: number) => ({
      id: `chapter-${i}`,
      title: ch.title,
      start: ch.offset,
      end: i < rawChapters.length - 1 ? rawChapters[i + 1].offset : totalLen
    }))
  } catch {
    return [{ id: 'chapter-0', title: '全文', start: 0, end: 0 }]
  }
}

function isChapterTitle(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) return false

  // 纯数字目录: 1、001 等（排除纯数字短行误匹配，要求 1-4 位数字）
  if (/^\d{1,4}$/.test(trimmed)) return true

  // 纯汉字目录: 第一章、第一回、序章、楔子、卷一 等
  if (/^第[零一二三四五六七八九十百千万\d]{1,8}[章回部卷节]/.test(trimmed)) return true
  if (/^(序章|楔子|尾声|后记|番外|终章|引子|前言)$/.test(trimmed)) return true

  // 混合型目录: 第1章、第001章、第1节 等
  if (/^第\d{1,4}[章回篇卷节部]/.test(trimmed)) return true

  // 英文章节: Chapter 1、Chapter 01 等
  if (/^chapter\s*\d+/i.test(trimmed)) return true
  if (/^(volume|vol|section|part|lesson)\s*\d+/i.test(trimmed)) return true

  // 特殊前缀: vol.001、no.1 等
  if (/^(vol\.|no\.|ch\.|sec\.)\s*\d+/i.test(trimmed)) return true

  // 罗马数字章节: Ⅳ、第五章（带罗马数字）
  if (/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]+$/.test(trimmed)) return true
  if (/^第[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]+[章回部卷节]/.test(trimmed)) return true

  // 带点/空格的数字: 1.、1.1、1-1、01. 等
  if (/^\d{1,4}[.、．\-\s]\d{0,4}$/.test(trimmed)) return true

  return false
}

function getDefaultCover(): string {
  const covers = [
    'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTIwIiBoZWlnaHQ9IjE2MCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjMzIzMjMxIi8+PHBhdGggZD0iTTM2IDEzNmMtMi4yIDAtNC0xLjgtNC00VjI0YzAtMi4yIDEuOC00IDQtNGg0OGMyLjIgMCA0IDEuOCA0IDR2MTA4YzAgMi4yLTEuOCA0LTQgNHoiIGZpbGw9IiNmZmYiLz48cGF0aCBkPSJNMTA0IDIwVjI0YzAtMi4yLTEuOC00LTQtNGgtNGMtMi4yIDAtNC0xLjgtNC00di00Yy0yLjIgMC00LTEuOC00LTRoLTRjLTIuMiAwLTQtMS44LTQtNHYtNGMtMi4yIDAtNC0xLjgtNC00SDI0Yy0yLjIgMC00LTEuOC00LTR2LTRjLTEuMSAwLTItLjktMi0yaC00Yy0xLjEgMC0yLS45LTItMnYtNGMtLjU1IDAtMS4wNS4yMi0xLjQxLjYxbC00IDRjLS43Ny43Ny0uNzcgMi4wMSAwIDIuNzJsMTYgMTZjLjM2LjM2Ljg1LjYgMS40MS42aDgwYy41NiAwIDEuMDUtLjI0IDEuNDEtLjZsMTYtMTZjLjc3LS43Ny43Ny0yLjAxIDAtMi43MnoiIGZpbGw9IiM1NTU0NTQiLz48L3N2Zz4=',
    'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTIwIiBoZWlnaHQ9IjE2MCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjM2Q1YzcyIi8+PHBhdGggZD0iTTM2IDEzNmMtMi4yIDAtNC0xLjgtNC00VjI0YzAtMi4yIDEuOC00IDQtNGg0OGMyLjIgMCA0IDEuOCA0IDR2MTA4YzAgMi4yLTEuOCA0LTQgNHoiIGZpbGw9IiNmZmYiLz48cGF0aCBkPSJNMTA0IDIwVjI0YzAtMi4yLTEuOC00LTQtNGgtNGMtMi4yIDAtNC0xLjgtNC00di00Yy0yLjIgMC00LTEuOC00LTRoLTRjLTIuMiAwLTQtMS44LTQtNHYtNGMtMi4yIDAtNC0xLjgtNC00SDI0Yy0yLjIgMC00LTEuOC00LTR2LTRjLTEuMSAwLTItLjktMi0yaC00Yy0xLjEgMC0yLS45LTItMnYtNGMtLjU1IDAtMS4wNS4yMi0xLjQxLjYxbC00IDRjLS43Ny43Ny0uNzcgMi4wMSAwIDIuNzJsMTYgMTZjLjM2LjM2Ljg1LjYgMS40MS42aDgwYy41NiAwIDEuMDUtLjI0IDEuNDEtLjZsMTYtMTZjLjc3LS43Ny43Ny0yLjAxIDAtMi43MnoiIGZpbGw9IiM2ODkzYzgiLz48L3N2Zz4=',
    'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTIwIiBoZWlnaHQ9IjE2MCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwJSIgaGVpZ2h0PSIxMDAlIiBmaWxsPSIjZmY5NzU0Ii8+PHBhdGggZD0iTTM2IDEzNmMtMi4yIDAtNC0xLjgtNC00VjI0YzAtMi4yIDEuOC00IDQtNGg0OGMyLjIgMCA0IDEuOCA0IDRjMCAyLjItMS44IDQtNCA0em0wLTEwNGMtMi4yIDAtNC0xLjgtNC00di00Yy0yLjIgMC00LTEuOC00LTRoLTJjLTUuNSAwLTEwIDQuNS0xMCAxMHYxMDBjMCA1LjUgNC41IDEwIDEwIDEwaDQ4YzUuNSAwIDEwLTQuNSAxMC0xMHYtMTAwYzAtNS41LTQuNS0xMC0xMC0xMGgtMmMtMi4yIDAtNC0xLjgtNC00di00Yy0yLjIgMC00LTEuOC00LTR6IiBmaWxsPSIjZmZmZmZmIi8+PC9zdmc+'
  ]
  return covers[Math.floor(Math.random() * covers.length)]
}
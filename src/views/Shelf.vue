<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useBooksStore } from '@/stores/books'
import { useSettingsStore } from '@/stores/settings'
import { Plus, Search, BookOpen, Trash2, LayoutGrid, List, ChevronDown, X, FileText, BookMarked, Check } from 'lucide-vue-next'

const router = useRouter()
const booksStore = useBooksStore()
const settingsStore = useSettingsStore()

const showGrid = ref(true)
const selectedBooks = ref<string[]>([])
const showFilterDropdown = ref(false)

const filteredBooks = computed(() => booksStore.filteredBooks())

const filterOptions = [
  { value: 'all', label: '全部', icon: BookOpen },
  { value: 'txt', label: 'TXT', icon: FileText },
  { value: 'epub', label: 'EPUB', icon: BookMarked }
]

const currentFilter = computed(() => {
  return filterOptions.find(o => o.value === booksStore.filterType) || filterOptions[0]
})

async function handleUpload() {
  const filePaths = await window.electronAPI.openFileDialog()
  if (filePaths.length > 0) {
    await booksStore.addBooks(filePaths)
  }
}

function openBook(id: string) {
  router.push(`/reader/${id}`)
}

async function deleteSelectedBooks() {
  for (const id of selectedBooks.value) {
    await booksStore.deleteBook(id)
  }
  selectedBooks.value = []
}

function toggleSelect(id: string) {
  const index = selectedBooks.value.indexOf(id)
  if (index === -1) {
    selectedBooks.value.push(id)
  } else {
    selectedBooks.value.splice(index, 1)
  }
}

function selectAll() {
  if (selectedBooks.value.length === filteredBooks.value.length) {
    selectedBooks.value = []
  } else {
    selectedBooks.value = filteredBooks.value.map(b => b.id)
  }
}

function selectFilter(filter: string) {
  booksStore.filterType = filter as 'all' | 'txt' | 'epub'
  showFilterDropdown.value = false
}
</script>

<template>
  <div class="h-full flex flex-col bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-900 dark:to-slate-800">
    <!-- Header Toolbar -->
    <div class="flex-shrink-0 px-6 py-4">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-200 dark:shadow-indigo-900/30">
            <BookOpen class="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 class="text-xl font-bold text-slate-800 dark:text-white">我的书架</h1>
            <p class="text-xs text-slate-500 dark:text-slate-400">{{ filteredBooks.length }} 本书</p>
          </div>
        </div>

        <div class="flex items-center gap-3">
          <button
            @click="handleUpload"
            class="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-indigo-500 to-purple-600 text-white rounded-xl font-medium shadow-lg shadow-indigo-200 dark:shadow-indigo-900/30 hover:shadow-xl hover:shadow-indigo-200/50 dark:hover:shadow-indigo-900/40 transition-all duration-300 hover:-translate-y-0.5 active:translate-y-0"
          >
            <Plus class="w-5 h-5" />
            <span>添加书籍</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Search & Filter Bar -->
    <div class="flex-shrink-0 px-6 pb-4">
      <div class="flex items-center gap-4">
        <div class="flex-1 relative">
          <div class="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
            <Search class="w-5 h-5 text-slate-400" />
          </div>
          <input
            v-model="booksStore.searchQuery"
            type="text"
            placeholder="搜索书名..."
            class="w-full pl-12 pr-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent shadow-sm transition-all duration-200"
          />
        </div>

        <div class="relative">
          <button
            @click="showFilterDropdown = !showFilterDropdown"
            class="flex items-center gap-2 px-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-750 transition-all duration-200 shadow-sm"
          >
            <component :is="currentFilter.icon" class="w-4 h-4" />
            <span>{{ currentFilter.label }}</span>
            <ChevronDown class="w-4 h-4 text-slate-400" />
          </button>

          <div
            v-show="showFilterDropdown"
            class="absolute right-0 mt-2 w-36 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 overflow-hidden z-50"
          >
            <button
              v-for="option in filterOptions"
              :key="option.value"
              @click="selectFilter(option.value)"
              :class="[
                'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-all duration-150',
                booksStore.filterType === option.value
                  ? 'bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-750'
              ]"
            >
              <component :is="option.icon" class="w-4 h-4" />
              <span>{{ option.label }}</span>
              <Check v-if="booksStore.filterType === option.value" class="w-4 h-4 ml-auto" />
            </button>
          </div>
        </div>

        <div class="flex items-center gap-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-1 shadow-sm">
          <button
            :class="[
              'p-2 rounded-lg transition-all duration-200',
              showGrid ? 'bg-indigo-500 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-750'
            ]"
            @click="showGrid = true"
          >
            <LayoutGrid class="w-5 h-5" />
          </button>
          <button
            :class="[
              'p-2 rounded-lg transition-all duration-200',
              !showGrid ? 'bg-indigo-500 text-white shadow-md' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-750'
            ]"
            @click="showGrid = false"
          >
            <List class="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>

    <!-- Selection Toolbar -->
    <div v-if="selectedBooks.length > 0" class="flex-shrink-0 px-6 py-3">
      <div class="flex items-center justify-between bg-indigo-50 dark:bg-indigo-900/20 rounded-xl px-4 py-3 border border-indigo-200 dark:border-indigo-800">
        <div class="flex items-center gap-3">
          <div class="flex items-center gap-2">
            <div class="w-5 h-5 rounded-full border-2 border-indigo-500 bg-indigo-500 flex items-center justify-center">
              <Check class="w-3 h-3 text-white" />
            </div>
            <span class="text-sm font-medium text-indigo-700 dark:text-indigo-300">已选择 {{ selectedBooks.length }} 本书</span>
          </div>
          <button
            @click="selectAll"
            class="text-sm text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
          >
            {{ selectedBooks.length === filteredBooks.length ? '取消全选' : '全选' }}
          </button>
        </div>
        <button
          @click="deleteSelectedBooks"
          class="flex items-center gap-2 px-3 py-1.5 bg-red-500 text-white rounded-lg font-medium hover:bg-red-600 transition-all duration-200 shadow-sm"
        >
          <Trash2 class="w-4 h-4" />
          <span>删除选中</span>
        </button>
      </div>
    </div>

    <!-- Book Grid/List -->
    <div class="flex-1 overflow-auto px-6 pb-6">
      <div v-if="filteredBooks.length === 0" class="h-full flex flex-col items-center justify-center">
        <div class="w-24 h-24 rounded-2xl bg-gradient-to-br from-slate-200 to-slate-300 dark:from-slate-700 dark:to-slate-600 flex items-center justify-center mb-6 shadow-inner">
          <BookOpen class="w-12 h-12 text-slate-400" />
        </div>
        <h3 class="text-lg font-medium text-slate-700 dark:text-slate-300 mb-2">暂无书籍</h3>
        <p class="text-sm text-slate-500 dark:text-slate-400 mb-6">点击右上角"添加书籍"按钮开始阅读</p>
        <button
          @click="handleUpload"
          class="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-500 to-purple-600 text-white rounded-xl font-medium shadow-lg shadow-indigo-200 dark:shadow-indigo-900/30 hover:shadow-xl transition-all duration-300"
        >
          <Plus class="w-5 h-5" />
          <span>添加书籍</span>
        </button>
      </div>

      <!-- Grid View -->
      <div v-else-if="showGrid" class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
        <div
          v-for="book in filteredBooks"
          :key="book.id"
          :class="[
            'group relative cursor-pointer transition-all duration-300',
            selectedBooks.includes(book.id) ? 'scale-95' : 'hover:scale-[1.02]'
          ]"
          @click="openBook(book.id)"
          @contextmenu.prevent="toggleSelect(book.id)"
        >
          <!-- Selection Checkbox -->
          <div class="absolute top-3 left-3 z-20">
            <button
              @click.stop="toggleSelect(book.id)"
              :class="[
                'w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all duration-200',
                selectedBooks.includes(book.id)
                  ? 'border-indigo-500 bg-indigo-500 shadow-md'
                  : 'border-white/80 bg-white/80 backdrop-blur-sm hover:bg-white hover:border-white'
              ]"
            >
              <Check v-if="selectedBooks.includes(book.id)" class="w-4 h-4 text-white" />
            </button>
          </div>

          <!-- Book Cover Card -->
          <div :class="[
            'relative rounded-2xl overflow-hidden shadow-lg transition-all duration-300',
            selectedBooks.includes(book.id) ? 'ring-2 ring-indigo-500 ring-offset-2' : 'group-hover:shadow-xl group-hover:shadow-slate-200/50 dark:group-hover:shadow-slate-900/50'
          ]">
            <!-- Cover Image -->
            <div class="aspect-[3/4] bg-gradient-to-br from-slate-200 to-slate-300 dark:from-slate-700 dark:to-slate-600 flex items-center justify-center overflow-hidden">
              <img
                v-if="book.cover"
                :src="book.cover"
                :alt="book.title"
                class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div v-else class="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-indigo-100 to-purple-100 dark:from-indigo-900/30 dark:to-purple-900/30">
                <BookOpen class="w-10 h-10 text-indigo-400" />
              </div>
            </div>

            <!-- Gradient Overlay -->
            <div class="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

            <!-- Book Info -->
            <div class="absolute bottom-0 left-0 right-0 p-3 text-white">
              <h3 class="font-medium text-sm truncate mb-2 drop-shadow-md">{{ book.title }}</h3>
              
              <!-- Progress Bar -->
              <div class="relative h-1.5 bg-white/30 rounded-full overflow-hidden">
                <div
                  class="absolute inset-y-0 left-0 bg-gradient-to-r from-indigo-400 to-purple-400 rounded-full transition-all duration-500"
                  :style="{ width: `${book.progress}%` }"
                />
              </div>
              <p v-if="book.readingProgress?.chapterTitle" class="text-xs text-white/80 mt-1 truncate">
                读至 {{ book.readingProgress.chapterTitle }}
              </p>
            </div>

            <!-- Type Badge -->
            <div :class="[
              'absolute top-3 right-3 px-2 py-0.5 rounded-full text-xs font-medium',
              book.type === 'txt'
                ? 'bg-amber-500/90 text-white'
                : 'bg-emerald-500/90 text-white'
            ]">
              {{ book.type.toUpperCase() }}
            </div>
          </div>
        </div>
      </div>

      <!-- List View -->
      <div v-else class="space-y-3">
        <div
          v-for="book in filteredBooks"
          :key="book.id"
          :class="[
            'group flex items-center gap-4 p-4 rounded-xl cursor-pointer transition-all duration-200',
            selectedBooks.includes(book.id)
              ? 'bg-indigo-50 dark:bg-indigo-900/20 ring-2 ring-indigo-500'
              : 'bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 shadow-sm hover:shadow-md'
          ]"
          @click="openBook(book.id)"
          @contextmenu.prevent="toggleSelect(book.id)"
        >
          <!-- Selection Checkbox -->
          <button
            @click.stop="toggleSelect(book.id)"
            :class="[
              'w-6 h-6 rounded-lg border-2 flex items-center justify-center flex-shrink-0 transition-all duration-200',
              selectedBooks.includes(book.id)
                ? 'border-indigo-500 bg-indigo-500'
                : 'border-slate-300 dark:border-slate-600 hover:border-indigo-400'
            ]"
          >
            <Check v-if="selectedBooks.includes(book.id)" class="w-4 h-4 text-white" />
          </button>

          <!-- Cover Image -->
          <div class="w-14 h-20 rounded-lg bg-gradient-to-br from-slate-200 to-slate-300 dark:from-slate-700 dark:to-slate-600 flex-shrink-0 overflow-hidden">
            <img
              v-if="book.cover"
              :src="book.cover"
              :alt="book.title"
              class="w-full h-full object-cover"
            />
            <div v-else class="w-full h-full flex items-center justify-center bg-gradient-to-br from-indigo-100 to-purple-100 dark:from-indigo-900/30 dark:to-purple-900/30">
              <BookOpen class="w-7 h-7 text-indigo-400" />
            </div>
          </div>

          <!-- Book Info -->
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-2">
              <h3 class="font-medium text-slate-800 dark:text-white truncate">{{ book.title }}</h3>
              <span :class="[
                'px-2 py-0.5 rounded-full text-xs font-medium',
                book.type === 'txt'
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
              ]">
                {{ book.type.toUpperCase() }}
              </span>
            </div>
            <p v-if="book.readingProgress?.chapterTitle" class="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
              读至 {{ book.readingProgress.chapterTitle }}
            </p>
            <div class="mt-2">
              <div class="h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                <div
                  class="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-500"
                  :style="{ width: `${book.progress}%` }"
                />
              </div>
            </div>
          </div>

          <!-- Action Button -->
          <button
            @click.stop="toggleSelect(book.id)"
            :class="[
              'p-2 rounded-lg transition-all duration-200 opacity-0 group-hover:opacity-100',
              selectedBooks.includes(book.id)
                ? 'bg-indigo-500 text-white'
                : 'bg-slate-100 dark:bg-slate-700 text-slate-500 hover:bg-indigo-100 dark:hover:bg-indigo-900/30 hover:text-indigo-600 dark:hover:text-indigo-400'
            ]"
          >
            <Check v-if="selectedBooks.includes(book.id)" class="w-5 h-5" />
            <X v-else class="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

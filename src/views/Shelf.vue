<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useBooksStore } from '@/stores/books'
import { useSettingsStore } from '@/stores/settings'
import { Plus, Search, BookOpen, Trash2, LayoutGrid, List } from 'lucide-vue-next'

const router = useRouter()
const booksStore = useBooksStore()
const settingsStore = useSettingsStore()

const showGrid = ref(true)
const selectedBooks = ref<string[]>([])

const filteredBooks = computed(() => booksStore.filteredBooks())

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
</script>

<template>
  <div class="h-full flex flex-col">
    <!-- Toolbar -->
    <div class="h-12 bg-gray-100 border-b border-gray-200 flex items-center px-4 gap-4 flex-shrink-0">
      <button
        @click="handleUpload"
        class="flex items-center gap-2 px-3 py-1.5 bg-blue-500 text-white rounded hover:bg-blue-600 transition-colors"
      >
        <Plus :size="18" />
        <span>上传书籍</span>
      </button>

      <div class="flex-1 relative">
        <Search :size="18" class="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          v-model="booksStore.searchQuery"
          type="text"
          placeholder="搜索书名..."
          class="w-full pl-10 pr-4 py-1.5 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div class="flex items-center gap-2">
        <button
          :class="[
            'px-3 py-1.5 rounded transition-colors',
            booksStore.filterType === 'all' ? 'bg-blue-500 text-white' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
          ]"
          @click="booksStore.filterType = 'all'"
        >
          全部
        </button>
        <button
          :class="[
            'px-3 py-1.5 rounded transition-colors',
            booksStore.filterType === 'txt' ? 'bg-blue-500 text-white' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
          ]"
          @click="booksStore.filterType = 'txt'"
        >
          TXT
        </button>
        <button
          :class="[
            'px-3 py-1.5 rounded transition-colors',
            booksStore.filterType === 'epub' ? 'bg-blue-500 text-white' : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
          ]"
          @click="booksStore.filterType = 'epub'"
        >
          EPUB
        </button>
      </div>

      <div class="flex items-center gap-1 border-l border-gray-300 pl-4">
        <button
          :class="[
            'p-1.5 rounded transition-colors',
            showGrid ? 'bg-gray-300' : 'hover:bg-gray-200'
          ]"
          @click="showGrid = true"
        >
          <LayoutGrid :size="20" />
        </button>
        <button
          :class="[
            'p-1.5 rounded transition-colors',
            !showGrid ? 'bg-gray-300' : 'hover:bg-gray-200'
          ]"
          @click="showGrid = false"
        >
          <List :size="20" />
        </button>
      </div>
    </div>

    <!-- Selection Toolbar -->
    <div v-if="selectedBooks.length > 0" class="h-10 bg-blue-50 border-b border-blue-200 flex items-center px-4 gap-4 flex-shrink-0">
      <span>已选择 {{ selectedBooks.length }} 本书</span>
      <button
        @click="deleteSelectedBooks"
        class="flex items-center gap-2 px-3 py-1 bg-red-500 text-white rounded hover:bg-red-600 transition-colors"
      >
        <Trash2 :size="16" />
        删除
      </button>
      <button
        @click="selectAll"
        class="px-3 py-1 border border-gray-300 rounded hover:bg-gray-100 transition-colors"
      >
        {{ selectedBooks.length === filteredBooks.length ? '取消全选' : '全选' }}
      </button>
    </div>

    <!-- Book List -->
    <div class="flex-1 overflow-auto p-6">
      <div v-if="filteredBooks.length === 0" class="h-full flex flex-col items-center justify-center text-gray-400">
        <BookOpen :size="64" class="mb-4" />
        <p class="text-lg">暂无书籍</p>
        <p class="text-sm mt-2">点击上方"上传书籍"按钮添加</p>
      </div>

      <div v-else-if="showGrid" class="grid grid-cols-4 gap-4">
        <div
          v-for="book in filteredBooks"
          :key="book.id"
          :class="[
            'cursor-pointer group relative rounded-lg overflow-hidden border-2 transition-all',
            selectedBooks.includes(book.id) ? 'border-blue-500' : 'border-transparent hover:border-gray-300'
          ]"
          @click="openBook(book.id)"
          @contextmenu.prevent="toggleSelect(book.id)"
        >
          <div class="absolute top-2 left-2 z-10">
            <div
              :class="[
                'w-5 h-5 rounded-full border-2 flex items-center justify-center',
                selectedBooks.includes(book.id) ? 'border-blue-500 bg-blue-500' : 'border-white bg-white/80'
              ]"
              @click.stop="toggleSelect(book.id)"
            >
              <svg v-if="selectedBooks.includes(book.id)" class="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7" />
              </svg>
            </div>
          </div>

          <div class="aspect-[3/4] bg-gray-200 flex items-center justify-center overflow-hidden">
            <img
              v-if="book.cover"
              :src="book.cover"
              :alt="book.title"
              class="w-full h-full object-cover"
            />
            <div v-else class="text-4xl text-gray-400">📖</div>
          </div>

          <div class="p-3 bg-white">
            <h3 class="font-medium text-sm truncate">{{ book.title }}</h3>
            <div class="mt-2">
              <div class="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                <div
                  class="h-full bg-blue-500 transition-all"
                  :style="{ width: `${book.progress}%` }"
                />
              </div>
              <p class="text-xs text-gray-500 mt-1">{{ book.progress }}%</p>
            </div>
          </div>

          <div class="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
        </div>
      </div>

      <div v-else class="space-y-2">
        <div
          v-for="book in filteredBooks"
          :key="book.id"
          :class="[
            'flex items-center gap-4 p-3 rounded-lg cursor-pointer transition-all',
            selectedBooks.includes(book.id) ? 'bg-blue-50 border-2 border-blue-500' : 'hover:bg-gray-50 border-2 border-transparent'
          ]"
          @click="openBook(book.id)"
          @contextmenu.prevent="toggleSelect(book.id)"
        >
          <div
            :class="[
              'w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0',
              selectedBooks.includes(book.id) ? 'border-blue-500 bg-blue-500' : 'border-gray-300'
            ]"
            @click.stop="toggleSelect(book.id)"
          >
            <svg v-if="selectedBooks.includes(book.id)" class="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7" />
            </svg>
          </div>

          <div class="w-12 h-16 bg-gray-200 rounded flex-shrink-0">
            <img
              v-if="book.cover"
              :src="book.cover"
              :alt="book.title"
              class="w-full h-full object-cover rounded"
            />
            <span v-else class="text-xl flex items-center justify-center h-full">📖</span>
          </div>

          <div class="flex-1 min-w-0">
            <h3 class="font-medium truncate">{{ book.title }}</h3>
            <div class="mt-1">
              <div class="h-1 bg-gray-200 rounded-full overflow-hidden">
                <div
                  class="h-full bg-blue-500 transition-all"
                  :style="{ width: `${book.progress}%` }"
                />
              </div>
            </div>
          </div>

          <div class="text-sm text-gray-500">
            {{ book.type.toUpperCase() }}
          </div>

          <div class="text-sm text-gray-400">
            {{ book.progress }}%
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
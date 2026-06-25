import { createRouter, createWebHistory } from 'vue-router'
import Shelf from '@/views/Shelf.vue'
import Reader from '@/views/Reader.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'Shelf',
      component: Shelf
    },
    {
      path: '/reader/:id',
      name: 'Reader',
      component: Reader
    }
  ]
})

export default router
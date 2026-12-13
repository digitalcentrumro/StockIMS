import { categoryCollectionHandlers } from '@/lib/category-route-handlers'

const handlers = categoryCollectionHandlers({
  modelKey: 'consumableCategory',
  relationCountKey: 'consumables',
  auditEntity: 'ConsumableCategory',
})

export const GET = handlers.GET
export const POST = handlers.POST

import { categoryItemHandlers } from '@/lib/category-route-handlers'

const handlers = categoryItemHandlers({
  modelKey: 'consumableCategory',
  relationCountKey: 'consumables',
  auditEntity: 'ConsumableCategory',
})

export const PUT = handlers.PUT
export const DELETE = handlers.DELETE

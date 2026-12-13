import { categoryItemHandlers } from '@/lib/category-route-handlers'

const handlers = categoryItemHandlers({
  modelKey: 'accessoryCategory',
  relationCountKey: 'accessories',
  auditEntity: 'AccessoryCategory',
})

export const PUT = handlers.PUT
export const DELETE = handlers.DELETE

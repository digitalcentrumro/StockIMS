import { categoryItemHandlers } from '@/lib/category-route-handlers'

const handlers = categoryItemHandlers({
  modelKey: 'componentCategory',
  relationCountKey: 'components',
  auditEntity: 'ComponentCategory',
})

export const PUT = handlers.PUT
export const DELETE = handlers.DELETE

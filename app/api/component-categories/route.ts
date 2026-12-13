import { categoryCollectionHandlers } from '@/lib/category-route-handlers'

const handlers = categoryCollectionHandlers({
  modelKey: 'componentCategory',
  relationCountKey: 'components',
  auditEntity: 'ComponentCategory',
})

export const GET = handlers.GET
export const POST = handlers.POST

import { categoryCollectionHandlers } from '@/lib/category-route-handlers'

const handlers = categoryCollectionHandlers({
  modelKey: 'accessoryCategory',
  relationCountKey: 'accessories',
  auditEntity: 'AccessoryCategory',
})

export const GET = handlers.GET
export const POST = handlers.POST

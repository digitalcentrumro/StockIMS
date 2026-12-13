import { requireAuth } from './permissions'

export async function requireUserActivityAccess(userId: string) {
  const permissions = await requireAuth()
  if (permissions.userId !== userId && !permissions.hasFullAccess && permissions.permissions['manage.users'] !== true) {
    throw new Error('Forbidden: You may view your own activity. Viewing another user requires the Manage users permission.')
  }
  return permissions
}

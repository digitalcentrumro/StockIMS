export type BoardScope = 'PERSONAL' | 'TEAM'
export type BoardStatus = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE'
export type BoardItemType = 'NOTE' | 'TASK'
export type BoardArchiveFilter = 'ACTIVE' | 'ARCHIVED' | 'ALL'

export interface BoardUser {
  id: string
  name: string | null
  username: string
  avatar: string | null
}

export interface BoardItem {
  id: string
  scope: BoardScope
  itemType: BoardItemType
  title: string
  description: string | null
  status: BoardStatus
  position: number
  ownerId?: string | null
  assigneeId?: string | null
  dueDate: string | null
  completedAt: string | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
  createdBy: BoardUser
  assignee: BoardUser | null
}

export interface BoardNote {
  id: string
  body: string
  createdAt: string
  updatedAt: string
  author: BoardUser
}

export interface BoardHistoryEntry {
  id: string
  action: string
  createdAt: string
  actor: BoardUser | null
  details: { summary?: string; [key: string]: unknown }
}

export interface BoardItemDetails extends BoardItem {
  notes: BoardNote[]
}

export interface BoardStats {
  open: number
  inProgress: number
  assignedToMe: number
  completedThisWeek: number
}

export interface BoardResponse {
  items: BoardItem[]
  stats: BoardStats
  settings: { autoArchiveDays: number }
  viewer: { id: string; canManageSettings: boolean }
}

export const BOARD_COLUMNS: Array<{ status: BoardStatus; title: string; description: string; tone: string }> = [
  { status: 'TODO', title: 'To Do', description: 'Ready to start', tone: 'slate' },
  { status: 'IN_PROGRESS', title: 'In Progress', description: 'Work underway', tone: 'sky' },
  { status: 'IN_REVIEW', title: 'Almost Ready', description: 'Final checks', tone: 'violet' },
  { status: 'DONE', title: 'Done', description: 'Recently completed', tone: 'emerald' },
]

export const BOARD_STATUS_BADGE_CLASS: Record<BoardStatus, string> = {
  TODO: 'border-slate-500/50 bg-slate-500/20 text-slate-700 dark:text-slate-100',
  IN_PROGRESS: 'border-sky-500/50 bg-sky-500/20 text-sky-700 dark:text-sky-100',
  IN_REVIEW: 'border-violet-500/50 bg-violet-500/20 text-violet-700 dark:text-violet-100',
  DONE: 'border-emerald-500/50 bg-emerald-500/20 text-emerald-700 dark:text-emerald-100',
}

export function boardUserName(user: BoardUser | null | undefined) {
  return user?.name || user?.username || 'Unassigned'
}

export function boardUserInitials(user: BoardUser | null | undefined) {
  return boardUserName(user).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || '?'
}

export function boardUserAvatarUrl(user: BoardUser | null | undefined) {
  const avatar = user?.avatar?.trim()
  if (!avatar || !user) return null
  if (/^(?:https?:|data:|blob:)/i.test(avatar) || avatar.startsWith('/')) return avatar
  return `/api/users/${encodeURIComponent(user.id)}/avatar`
}

export function boardStatusLabel(status: BoardStatus) {
  return BOARD_COLUMNS.find((column) => column.status === status)?.title || status
}

export function boardItemTypeLabel(value: BoardItemType) {
  return value === 'TASK' ? 'Task' : 'Note'
}

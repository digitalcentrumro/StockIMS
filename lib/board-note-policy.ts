export const BOARD_NOTE_EDIT_WINDOW_MS = 60 * 60 * 1000

export function canEditBoardNote(createdAt: Date | string, now = new Date()) {
  const createdAtMs = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime()
  return Number.isFinite(createdAtMs) && now.getTime() - createdAtMs <= BOARD_NOTE_EDIT_WINDOW_MS
}

export function getBoardNoteEditDeadline(createdAt: Date | string) {
  const createdAtMs = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime()
  return new Date(createdAtMs + BOARD_NOTE_EDIT_WINDOW_MS)
}

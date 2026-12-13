export const BOARD_COLUMN_PAGE_SIZE = 5

export function getBoardColumnPage(itemCount: number, requestedPage: number) {
  const totalPages = Math.max(1, Math.ceil(itemCount / BOARD_COLUMN_PAGE_SIZE))
  const page = Math.max(1, Math.min(requestedPage, totalPages))
  const start = (page - 1) * BOARD_COLUMN_PAGE_SIZE

  return {
    page,
    totalPages,
    start,
    end: Math.min(start + BOARD_COLUMN_PAGE_SIZE, itemCount),
  }
}

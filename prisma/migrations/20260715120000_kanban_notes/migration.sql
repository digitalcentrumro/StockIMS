CREATE TABLE "kanban_notes" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "kanban_notes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "kanban_notes_itemId_createdAt_idx" ON "kanban_notes"("itemId", "createdAt");
CREATE INDEX "kanban_notes_authorId_idx" ON "kanban_notes"("authorId");

ALTER TABLE "kanban_notes"
  ADD CONSTRAINT "kanban_notes_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "kanban_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "kanban_notes"
  ADD CONSTRAINT "kanban_notes_authorId_fkey"
  FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

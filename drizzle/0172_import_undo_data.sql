-- Doctor shares import (owner, 2026-12-13): what an import CHANGED, so Undo can put it back.
ALTER TABLE "import_batches" ADD COLUMN "undo_data" jsonb;
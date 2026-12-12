-- Hand-written (D-024): drizzle-kit generated a table rebuild that copies `version`
-- from the old table (which does not have it yet) and relies on PRAGMA foreign_keys=OFF,
-- a no-op inside the migrator's transaction. Adding the column in place keeps every
-- row, foreign key and index of `supplies` untouched; existing rows start at version 1.
ALTER TABLE `supplies` ADD COLUMN `version` integer DEFAULT 1 NOT NULL CONSTRAINT "supplies_version_positive" CHECK(`version` >= 1);

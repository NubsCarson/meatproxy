-- Adds per-link Network invite domain storage (empty string = disabled).
ALTER TABLE links ADD COLUMN network TEXT NOT NULL DEFAULT '';

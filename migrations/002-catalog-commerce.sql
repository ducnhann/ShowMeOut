ALTER TABLE owned_resources DROP CONSTRAINT IF EXISTS owned_resources_kind_check;
ALTER TABLE owned_resources ADD CONSTRAINT owned_resources_kind_check CHECK(kind IN ('cart','checkout','order'));
ALTER TABLE owned_resources ADD COLUMN IF NOT EXISTS state jsonb;

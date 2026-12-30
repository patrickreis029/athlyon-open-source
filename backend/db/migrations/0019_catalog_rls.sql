SET search_path = athlyon, pg_catalog;
-- Original exercise text is static, global and contains no tenant/user data.
-- Enforce explicit select-only policy rather than an implicit RLS exception.
ALTER TABLE training_exercise_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE training_exercise_catalog FORCE ROW LEVEL SECURITY;
CREATE POLICY training_catalog_read_only ON training_exercise_catalog
 FOR SELECT TO athlyon_app USING(true);

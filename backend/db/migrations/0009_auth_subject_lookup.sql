-- Preparatory server-side identity lookup. No Supabase connection, auth schema
-- modification, LOGIN role or public Data API exposure. A trusted backend sets
-- verified subject and route scope locally inside one transaction.
SET search_path=athlyon,pg_catalog;
CREATE ROLE athlyon_auth_lookup NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_auth_lookup;
GRANT SELECT(id,auth_subject,enabled) ON principal TO athlyon_auth_lookup;
GRANT SELECT(tenant_id,principal_id,unit_id,role_name,enabled) ON membership TO athlyon_auth_lookup;
GRANT EXECUTE ON FUNCTION ctx_tenant(),ctx_unit() TO athlyon_auth_lookup;
CREATE POLICY auth_lookup_principal ON principal FOR SELECT TO athlyon_auth_lookup USING(
 enabled AND auth_subject=NULLIF(current_setting('athlyon.verified_subject',true),'')::uuid);
CREATE POLICY auth_lookup_membership ON membership FOR SELECT TO athlyon_auth_lookup USING(
 enabled AND tenant_id=ctx_tenant() AND (ctx_unit() IS NULL OR unit_id IS NULL OR unit_id=ctx_unit())
 AND EXISTS(SELECT 1 FROM principal p WHERE p.id=principal_id AND p.enabled));

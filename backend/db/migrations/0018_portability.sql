-- Metadata receipts only: no export files or secrets. Fixture ownership only.
SET search_path=athlyon,pg_catalog;
CREATE TABLE portability_receipt (
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),
 format text NOT NULL CHECK(format IN('json','csv')),
 package_sha256 text NOT NULL CHECK(package_sha256 ~ '^[0-9a-f]{64}$'),
 manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='object'),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,unit_id,id),FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
ALTER TABLE portability_receipt ENABLE ROW LEVEL SECURITY;
ALTER TABLE portability_receipt FORCE ROW LEVEL SECURITY;
CREATE POLICY portability_read ON portability_receipt FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY portability_insert ON portability_receipt FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
REVOKE ALL ON portability_receipt FROM PUBLIC;
GRANT SELECT ON portability_receipt TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,format,package_sha256,manifest) ON portability_receipt TO athlyon_app;
CREATE TRIGGER audit_portability_receipt AFTER INSERT ON portability_receipt FOR EACH ROW EXECUTE FUNCTION audit_write();

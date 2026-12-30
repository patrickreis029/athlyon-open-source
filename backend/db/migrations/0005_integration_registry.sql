-- Inventory only. This schema cannot store credentials, addresses, remote
-- endpoints, hardware settings or authenticated/homologated connection states.
SET search_path=athlyon,pg_catalog;
CREATE TABLE integration_registry(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,
 provider text NOT NULL CHECK(provider IN('pagarme','stone','athlyon_api','athlyon_webhooks','wellhub','totalpass','access_iot','controlid','topdata','henry','digicon')),
 requirements_reviewed boolean NOT NULL DEFAULT false,
 sandbox_plan_reviewed boolean NOT NULL DEFAULT false,
 data_scope_reviewed boolean NOT NULL DEFAULT false,
 status text GENERATED ALWAYS AS(CASE
 WHEN requirements_reviewed AND sandbox_plan_reviewed AND data_scope_reviewed THEN 'awaiting_homologation'
 WHEN requirements_reviewed OR sandbox_plan_reviewed OR data_scope_reviewed THEN 'local_checklist'
 ELSE 'not_started' END) STORED,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,provider),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE TABLE integration_diagnostic(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,registry_id uuid NOT NULL,
 requirements_reviewed boolean NOT NULL,
 sandbox_plan_reviewed boolean NOT NULL,
 data_scope_reviewed boolean NOT NULL,
 result text GENERATED ALWAYS AS(CASE WHEN requirements_reviewed AND sandbox_plan_reviewed AND data_scope_reviewed
 THEN 'local_checklist_complete' ELSE 'local_checklist_incomplete' END) STORED,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,unit_id,registry_id) REFERENCES integration_registry(tenant_id,unit_id,id)
);
CREATE INDEX integration_diagnostic_history ON integration_diagnostic(tenant_id,unit_id,registry_id,created_at);
ALTER TABLE integration_registry ENABLE ROW LEVEL SECURITY; ALTER TABLE integration_registry FORCE ROW LEVEL SECURITY;
ALTER TABLE integration_diagnostic ENABLE ROW LEVEL SECURITY; ALTER TABLE integration_diagnostic FORCE ROW LEVEL SECURITY;
CREATE POLICY integration_registry_owner ON integration_registry FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY integration_diagnostic_owner_read ON integration_diagnostic FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY integration_diagnostic_owner_insert ON integration_diagnostic FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
REVOKE ALL ON integration_registry,integration_diagnostic FROM PUBLIC;
GRANT SELECT ON integration_registry,integration_diagnostic TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,provider),UPDATE(requirements_reviewed,sandbox_plan_reviewed,data_scope_reviewed) ON integration_registry TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,registry_id) ON integration_diagnostic TO athlyon_app;
CREATE FUNCTION integration_registry_timestamp() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog AS $$
 BEGIN NEW.updated_at:=clock_timestamp(); RETURN NEW; END $$;
CREATE TRIGGER integration_registry_timestamp BEFORE UPDATE ON integration_registry FOR EACH ROW EXECUTE FUNCTION integration_registry_timestamp();
CREATE FUNCTION integration_diagnostic_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 BEGIN
 SELECT r.requirements_reviewed,r.sandbox_plan_reviewed,r.data_scope_reviewed INTO STRICT
 NEW.requirements_reviewed,NEW.sandbox_plan_reviewed,NEW.data_scope_reviewed
 FROM integration_registry r WHERE r.tenant_id=NEW.tenant_id AND r.unit_id=NEW.unit_id AND r.id=NEW.registry_id;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION integration_registry_timestamp(),integration_diagnostic_snapshot() FROM PUBLIC;
CREATE TRIGGER integration_diagnostic_snapshot BEFORE INSERT ON integration_diagnostic FOR EACH ROW EXECUTE FUNCTION integration_diagnostic_snapshot();
CREATE TRIGGER audit_integration_registry AFTER INSERT OR UPDATE ON integration_registry FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_integration_diagnostic AFTER INSERT ON integration_diagnostic FOR EACH ROW EXECUTE FUNCTION audit_write();

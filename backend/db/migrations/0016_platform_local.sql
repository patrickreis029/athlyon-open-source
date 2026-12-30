-- Isolated Athlyon SaaS control plane. Local fixture metadata only; no
-- operational tenant suspension, payment, billing or cross-tenant student access.
CREATE ROLE athlyon_platform_admin NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE athlyon_platform_audit NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA athlyon_platform;
REVOKE ALL ON SCHEMA athlyon_platform FROM PUBLIC;
GRANT USAGE ON SCHEMA athlyon_platform TO athlyon_platform_admin,athlyon_platform_audit;
GRANT USAGE ON SCHEMA athlyon TO athlyon_platform_admin;
SET search_path=athlyon_platform,pg_catalog;
CREATE TABLE admin_principal(
 id uuid PRIMARY KEY,auth_subject uuid NOT NULL UNIQUE,enabled boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION ctx_subject() RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS
 $$ SELECT nullif(current_setting('athlyon.platform_subject',true),'')::uuid $$;
CREATE FUNCTION is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,athlyon_platform AS
 $$ SELECT EXISTS(SELECT 1 FROM admin_principal p WHERE p.auth_subject=ctx_subject() AND p.enabled) $$;
ALTER TABLE admin_principal ENABLE ROW LEVEL SECURITY; ALTER TABLE admin_principal FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_self ON admin_principal FOR SELECT TO athlyon_platform_admin,athlyon_platform_audit
 USING(auth_subject=ctx_subject() AND enabled);
REVOKE ALL ON FUNCTION ctx_subject(),is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ctx_subject() TO athlyon_platform_admin,athlyon_platform_audit;
GRANT EXECUTE ON FUNCTION is_admin() TO athlyon_platform_admin;
GRANT SELECT(id,auth_subject,enabled) ON admin_principal TO athlyon_platform_admin,athlyon_platform_audit;

CREATE TABLE organization_control(
 tenant_id uuid PRIMARY KEY REFERENCES athlyon.tenant(id),
 local_status text NOT NULL DEFAULT 'draft' CHECK(local_status IN('draft','ready_for_review','paused','archived')),
 modules text[] NOT NULL DEFAULT ARRAY[]::text[] CHECK(cardinality(modules)<=12 AND array_position(modules,NULL) IS NULL
  AND modules <@ ARRAY['students','plans','finance','crm','agenda','inventory','training','operations','team','integrations','api','webhooks']::text[]),
 billing_readiness text NOT NULL DEFAULT 'not_configured' CHECK(billing_readiness IN('not_configured','requirements_reviewed','awaiting_homologation')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE control_audit(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 tenant_id uuid NOT NULL REFERENCES athlyon.tenant(id),
 admin_id uuid NOT NULL REFERENCES admin_principal(id),
 action text NOT NULL CHECK(action IN('INSERT','UPDATE')),
 local_status text NOT NULL,billing_readiness text NOT NULL,modules text[] NOT NULL,
 version integer NOT NULL,occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX control_audit_history ON control_audit(tenant_id,occurred_at,id);
ALTER TABLE organization_control ENABLE ROW LEVEL SECURITY; ALTER TABLE organization_control FORCE ROW LEVEL SECURITY;
ALTER TABLE control_audit ENABLE ROW LEVEL SECURITY; ALTER TABLE control_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY organization_platform_select ON organization_control FOR SELECT TO athlyon_platform_admin USING(is_admin());
CREATE POLICY organization_platform_insert ON organization_control FOR INSERT TO athlyon_platform_admin WITH CHECK(is_admin());
CREATE POLICY organization_platform_update ON organization_control FOR UPDATE TO athlyon_platform_admin USING(is_admin()) WITH CHECK(is_admin());
CREATE POLICY audit_platform_read ON control_audit FOR SELECT TO athlyon_platform_admin USING(is_admin());
CREATE POLICY audit_platform_writer ON control_audit FOR INSERT TO athlyon_platform_audit WITH CHECK(
 EXISTS(SELECT 1 FROM admin_principal p WHERE p.id=admin_id AND p.auth_subject=ctx_subject() AND p.enabled));
-- Organization and unit aggregates only. No access to company, principal,
-- membership, student, contract, finance or other operational tables.
CREATE POLICY platform_org_inventory ON athlyon.tenant FOR SELECT TO athlyon_platform_admin USING(athlyon_platform.is_admin());
CREATE POLICY platform_unit_inventory ON athlyon.unit FOR SELECT TO athlyon_platform_admin USING(athlyon_platform.is_admin());
GRANT SELECT(id,name) ON athlyon.tenant TO athlyon_platform_admin;
GRANT SELECT(tenant_id,id) ON athlyon.unit TO athlyon_platform_admin;
GRANT SELECT ON organization_control,control_audit TO athlyon_platform_admin;
GRANT INSERT(tenant_id) ON organization_control TO athlyon_platform_admin;
GRANT UPDATE(local_status,modules,billing_readiness) ON organization_control TO athlyon_platform_admin;
GRANT INSERT ON control_audit TO athlyon_platform_audit;
GRANT USAGE ON SEQUENCE control_audit_id_seq TO athlyon_platform_audit;
REVOKE ALL ON ALL TABLES IN SCHEMA athlyon_platform FROM PUBLIC;
CREATE FUNCTION version_control() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS
 $$ BEGIN NEW.version:=OLD.version+1; NEW.updated_at:=clock_timestamp(); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION version_control() FROM PUBLIC;
CREATE TRIGGER control_version BEFORE UPDATE ON organization_control FOR EACH ROW EXECUTE FUNCTION version_control();
CREATE FUNCTION audit_control() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,athlyon_platform AS $$
 DECLARE actor uuid;
 BEGIN
 SELECT id INTO STRICT actor FROM admin_principal WHERE auth_subject=ctx_subject() AND enabled;
 INSERT INTO control_audit(tenant_id,admin_id,action,local_status,billing_readiness,modules,version)
 VALUES(NEW.tenant_id,actor,TG_OP,NEW.local_status,NEW.billing_readiness,NEW.modules,NEW.version);
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION audit_control() FROM PUBLIC;
ALTER FUNCTION audit_control() OWNER TO athlyon_platform_audit;
CREATE TRIGGER platform_control_audit AFTER INSERT OR UPDATE ON organization_control FOR EACH ROW EXECUTE FUNCTION audit_control();

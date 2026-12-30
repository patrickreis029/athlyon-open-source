-- Local foundation only. Team profiles never confer ownership, integration or
-- synthetic payment authority. Invitations are local tracking records, not auth.
SET search_path=athlyon,pg_catalog;
CREATE ROLE athlyon_team_reader NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_team_reader;
GRANT SELECT ON membership,principal TO athlyon_team_reader;
GRANT EXECUTE ON FUNCTION ctx_actor(),ctx_tenant(),ctx_unit() TO athlyon_team_reader;
CREATE POLICY team_reader_membership ON membership FOR SELECT TO athlyon_team_reader
 USING(tenant_id=ctx_tenant());
CREATE POLICY team_reader_principal ON principal FOR SELECT TO athlyon_team_reader
 USING(id=ctx_actor() AND enabled);
CREATE FUNCTION team_owner(p_tenant uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT p_tenant=ctx_tenant() AND ctx_unit() IS NULL AND EXISTS(
 SELECT 1 FROM membership m JOIN principal p ON p.id=m.principal_id
 WHERE m.tenant_id=p_tenant AND m.principal_id=ctx_actor() AND m.enabled
 AND m.role_name='owner' AND m.unit_id IS NULL AND p.enabled)
 $$;
ALTER FUNCTION team_owner(uuid) OWNER TO athlyon_team_reader;
REVOKE ALL ON FUNCTION team_owner(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION team_owner(uuid) TO athlyon_app,athlyon_team_reader;
CREATE TABLE team_principal(tenant_id uuid REFERENCES tenant(id),principal_id uuid REFERENCES principal(id),display_name text NOT NULL CHECK(length(trim(display_name)) BETWEEN 1 AND 100),PRIMARY KEY(tenant_id,principal_id));
ALTER TABLE team_principal ENABLE ROW LEVEL SECURITY; ALTER TABLE team_principal FORCE ROW LEVEL SECURITY;
GRANT SELECT ON team_principal TO athlyon_team_reader,athlyon_app;
CREATE POLICY team_principal_reader ON team_principal FOR SELECT TO athlyon_team_reader USING(tenant_id=ctx_tenant());
CREATE POLICY team_principal_owner ON team_principal FOR SELECT TO athlyon_app USING(team_owner(tenant_id));
CREATE FUNCTION team_target(p_tenant uuid,p_principal uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT team_owner(p_tenant) AND p_principal<>ctx_actor() AND EXISTS(
 SELECT 1 FROM team_principal m WHERE m.tenant_id=p_tenant AND m.principal_id=p_principal)
 AND NOT EXISTS(SELECT 1 FROM membership m WHERE m.tenant_id=p_tenant AND m.principal_id=p_principal AND m.role_name='owner')
 $$;
ALTER FUNCTION team_target(uuid,uuid) OWNER TO athlyon_team_reader;
REVOKE ALL ON FUNCTION team_target(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION team_target(uuid,uuid) TO athlyon_app;
CREATE TABLE team_profile(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
 permissions text[] NOT NULL CHECK(cardinality(permissions) BETWEEN 1 AND 7
 AND permissions <@ ARRAY['read','student.write','plan.write','enrollment.write','invoice.read','invoice.write','audit.read']::text[]
 AND array_position(permissions,NULL) IS NULL
 AND ('read'=ANY(permissions) OR permissions=ARRAY['audit.read']::text[])
 AND (NOT ('invoice.write'=ANY(permissions)) OR 'invoice.read'=ANY(permissions))),
 enabled boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id), UNIQUE(tenant_id,unit_id,name),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
ALTER TABLE membership DROP CONSTRAINT membership_role_name_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_name_check CHECK(role_name IN ('owner','manager','reception','finance','auditor','custom'));
ALTER TABLE membership ADD COLUMN profile_id uuid;
ALTER TABLE membership ADD CONSTRAINT membership_custom_profile CHECK((role_name='custom' AND profile_id IS NOT NULL AND unit_id IS NOT NULL) OR (role_name<>'custom' AND profile_id IS NULL));
ALTER TABLE membership ADD CONSTRAINT membership_profile_fk FOREIGN KEY(tenant_id,unit_id,profile_id) REFERENCES team_profile(tenant_id,unit_id,id);
DROP INDEX membership_unit_role;
CREATE UNIQUE INDEX membership_unit_role ON membership(tenant_id,principal_id,unit_id,role_name) WHERE unit_id IS NOT NULL AND (role_name<>'custom' OR enabled);
CREATE TABLE team_invite(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,profile_id uuid NOT NULL,
 recipient_ref text NOT NULL CHECK(length(trim(recipient_ref)) BETWEEN 1 AND 100),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','revoked','expired','accepted')),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
 accepted_principal_id uuid REFERENCES principal(id),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id,profile_id) REFERENCES team_profile(tenant_id,unit_id,id),
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '7 days'),
 CHECK((status='accepted')=(accepted_principal_id IS NOT NULL))
);
ALTER TABLE team_profile ENABLE ROW LEVEL SECURITY; ALTER TABLE team_profile FORCE ROW LEVEL SECURITY;
ALTER TABLE team_invite ENABLE ROW LEVEL SECURITY; ALTER TABLE team_invite FORCE ROW LEVEL SECURITY;
-- Profile select for current assignee only or team owner. Membership policies
-- do not depend on profile queries; no policy recursion.
CREATE POLICY profile_self ON team_profile FOR SELECT TO athlyon_app,athlyon_domain
 USING(tenant_id=ctx_tenant() AND EXISTS(SELECT 1 FROM membership m WHERE m.tenant_id=team_profile.tenant_id AND m.profile_id=team_profile.id AND m.principal_id=ctx_actor() AND m.enabled));
CREATE POLICY profile_owner ON team_profile FOR ALL TO athlyon_app
 USING(team_owner(tenant_id)) WITH CHECK(team_owner(tenant_id));
GRANT SELECT ON team_profile TO athlyon_team_reader;
CREATE POLICY profile_team_reader ON team_profile FOR SELECT TO athlyon_team_reader USING(tenant_id=ctx_tenant());
CREATE FUNCTION team_profile_enabled(p_tenant uuid,p_unit uuid,p_profile uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT team_owner(p_tenant) AND EXISTS(SELECT 1 FROM team_profile p WHERE p.tenant_id=p_tenant AND p.unit_id=p_unit AND p.id=p_profile AND p.enabled)
 $$;
ALTER FUNCTION team_profile_enabled(uuid,uuid,uuid) OWNER TO athlyon_team_reader;
REVOKE ALL ON FUNCTION team_profile_enabled(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION team_profile_enabled(uuid,uuid,uuid) TO athlyon_app;
CREATE POLICY membership_team_owner_read ON membership FOR SELECT TO athlyon_app USING(team_owner(tenant_id));
CREATE POLICY membership_team_owner_insert ON membership FOR INSERT TO athlyon_app WITH CHECK(
 team_owner(tenant_id) AND team_target(tenant_id,principal_id) AND role_name='custom'
 AND team_profile_enabled(tenant_id,unit_id,profile_id));
CREATE POLICY membership_team_owner_update ON membership FOR UPDATE TO athlyon_app USING(
 team_target(tenant_id,principal_id) AND role_name<>'owner' AND unit_id IS NOT NULL)
 WITH CHECK(team_target(tenant_id,principal_id) AND role_name<>'owner' AND unit_id IS NOT NULL
 AND (NOT enabled OR role_name<>'custom' OR team_profile_enabled(tenant_id,unit_id,profile_id)));
CREATE POLICY team_invite_owner_read ON team_invite FOR SELECT TO athlyon_app USING(team_owner(tenant_id));
CREATE POLICY team_invite_owner_insert ON team_invite FOR INSERT TO athlyon_app WITH CHECK(team_owner(tenant_id) AND status='pending' AND expires_at>now()
 AND EXISTS(SELECT 1 FROM team_profile p WHERE p.tenant_id=team_invite.tenant_id AND p.unit_id=team_invite.unit_id AND p.id=profile_id AND p.enabled));
CREATE POLICY team_invite_owner_update ON team_invite FOR UPDATE TO athlyon_app
 USING(team_owner(tenant_id) AND status='pending')
 WITH CHECK(team_owner(tenant_id) AND (status='revoked' OR (status='expired' AND expires_at<=now())));
REVOKE ALL ON team_profile,team_invite FROM PUBLIC;
GRANT SELECT ON team_profile TO athlyon_app,athlyon_domain;
GRANT SELECT ON team_invite TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,name,permissions),UPDATE(name,permissions,enabled) ON team_profile TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,principal_id,role_name,profile_id), UPDATE(enabled) ON membership TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,profile_id,recipient_ref,expires_at),UPDATE(status) ON team_invite TO athlyon_app;
CREATE OR REPLACE FUNCTION can_unit(p_tenant uuid,p_unit uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT p_tenant=ctx_tenant() AND (ctx_unit() IS NULL OR p_unit=ctx_unit()) AND EXISTS(
 SELECT 1 FROM membership m
 LEFT JOIN team_profile p ON p.tenant_id=m.tenant_id AND p.unit_id=m.unit_id AND p.id=m.profile_id
 WHERE m.tenant_id=p_tenant AND m.principal_id=ctx_actor() AND m.enabled
 AND (m.unit_id IS NULL OR m.unit_id=p_unit)
 AND (role_permits(m.role_name,p_permission) OR (m.role_name='custom' AND p.enabled AND p_permission=ANY(p.permissions))))
 $$;
-- Only per-unit team records are auditable by the existing writer; owner
-- membership and tenant-wide system administration are not mutable here.
CREATE TRIGGER audit_team_profile AFTER INSERT OR UPDATE ON team_profile FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_team_invite AFTER INSERT OR UPDATE ON team_invite FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_team_membership AFTER INSERT OR UPDATE ON membership FOR EACH ROW WHEN(NEW.unit_id IS NOT NULL) EXECUTE FUNCTION audit_write();

-- Fixture-only signed invitation. Separate from historical team_invite tracking.
SET search_path=athlyon,pg_catalog;
CREATE ROLE athlyon_invite_acceptor NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_invite_acceptor;
GRANT EXECUTE ON FUNCTION ctx_actor(),ctx_tenant(),ctx_unit() TO athlyon_invite_acceptor;
CREATE TABLE team_bound_invite(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,profile_id uuid NOT NULL,
 target_principal_id uuid NOT NULL,inviter_id uuid NOT NULL REFERENCES principal(id),
 request_ref uuid NOT NULL,status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','revoked','accepted')),
 created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
 accepted_at timestamptz,accepted_session_id uuid,membership_id uuid,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,request_ref), UNIQUE(tenant_id,membership_id),
 FOREIGN KEY(tenant_id,unit_id,profile_id) REFERENCES team_profile(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,target_principal_id) REFERENCES team_principal(tenant_id,principal_id),
 CHECK(target_principal_id<>inviter_id),
 CHECK(expires_at>created_at AND expires_at<=created_at+interval '7 days'),
 CHECK((status='accepted' AND accepted_at IS NOT NULL AND accepted_session_id IS NOT NULL AND membership_id IS NOT NULL AND accepted_at<expires_at) OR
 (status<>'accepted' AND accepted_at IS NULL AND accepted_session_id IS NULL AND membership_id IS NULL))
);
ALTER TABLE team_bound_invite ENABLE ROW LEVEL SECURITY; ALTER TABLE team_bound_invite FORCE ROW LEVEL SECURITY;
REVOKE ALL ON team_bound_invite FROM PUBLIC;
GRANT SELECT ON team_bound_invite TO athlyon_app,athlyon_invite_acceptor;
GRANT INSERT(tenant_id,id,unit_id,profile_id,target_principal_id,inviter_id,request_ref),UPDATE(status) ON team_bound_invite TO athlyon_app;
CREATE POLICY bound_invite_owner_read ON team_bound_invite FOR SELECT TO athlyon_app USING(team_owner(tenant_id));
CREATE POLICY bound_invite_owner_insert ON team_bound_invite FOR INSERT TO athlyon_app
 WITH CHECK(team_owner(tenant_id) AND inviter_id=ctx_actor() AND team_target(tenant_id,target_principal_id) AND team_profile_enabled(tenant_id,unit_id,profile_id) AND status='pending');
CREATE POLICY bound_invite_owner_revoke ON team_bound_invite FOR UPDATE TO athlyon_app
 USING(team_owner(tenant_id) AND status='pending') WITH CHECK(team_owner(tenant_id) AND status='revoked');

-- Trusted dedicated fixture endpoint sets verified_subject, verifies it against
-- principal and then sets actor/scope. This NOLOGIN role is not granted to app.
GRANT SELECT(id,auth_subject,enabled) ON principal TO athlyon_invite_acceptor;
CREATE POLICY bound_invite_principal ON principal FOR SELECT TO athlyon_invite_acceptor
 USING(enabled AND auth_subject=NULLIF(current_setting('athlyon.verified_subject',true),'')::uuid);
CREATE POLICY bound_invite_target_read ON team_bound_invite FOR SELECT TO athlyon_invite_acceptor
 USING(tenant_id=ctx_tenant() AND unit_id=ctx_unit() AND target_principal_id=ctx_actor()
 AND EXISTS(SELECT 1 FROM principal p WHERE p.id=target_principal_id AND p.enabled));
-- Dedicated definer for eligibility avoids recursive RLS references from
-- invitation UPDATE into profile/membership SELECT and back to invitations.
CREATE ROLE athlyon_invite_eligibility NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_invite_eligibility;
GRANT EXECUTE ON FUNCTION ctx_actor(),ctx_tenant(),ctx_unit() TO athlyon_invite_eligibility;
GRANT SELECT(tenant_id,id,unit_id,enabled) ON team_profile TO athlyon_invite_eligibility;
GRANT SELECT(tenant_id,principal_id,unit_id,role_name,enabled) ON membership TO athlyon_invite_eligibility;
GRANT SELECT(id,enabled) ON principal TO athlyon_invite_eligibility;
CREATE POLICY bound_eligibility_profile ON team_profile FOR SELECT TO athlyon_invite_eligibility USING(tenant_id=ctx_tenant() AND unit_id=ctx_unit());
CREATE POLICY bound_eligibility_membership ON membership FOR SELECT TO athlyon_invite_eligibility USING(tenant_id=ctx_tenant() AND (role_name='owner' OR principal_id=ctx_actor()));
CREATE POLICY bound_eligibility_principal ON principal FOR SELECT TO athlyon_invite_eligibility USING(enabled);
CREATE FUNCTION bound_invite_eligible(t uuid,u uuid,p uuid,inviter uuid,target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,athlyon AS $$
 SELECT t=ctx_tenant() AND u=ctx_unit() AND target=ctx_actor() AND EXISTS(SELECT 1 FROM team_profile tp WHERE tp.tenant_id=t AND tp.unit_id=u AND tp.id=p AND tp.enabled)
 AND EXISTS(SELECT 1 FROM membership m JOIN principal op ON op.id=m.principal_id AND op.enabled WHERE m.tenant_id=t AND m.principal_id=inviter AND m.role_name='owner' AND m.unit_id IS NULL AND m.enabled)
 AND NOT EXISTS(SELECT 1 FROM membership m WHERE m.tenant_id=t AND m.principal_id=target AND m.role_name='owner')
$$;
ALTER FUNCTION bound_invite_eligible(uuid,uuid,uuid,uuid,uuid) OWNER TO athlyon_invite_eligibility;
REVOKE ALL ON FUNCTION bound_invite_eligible(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bound_invite_eligible(uuid,uuid,uuid,uuid,uuid) TO athlyon_invite_acceptor;
GRANT UPDATE(status,accepted_at,accepted_session_id,membership_id) ON team_bound_invite TO athlyon_invite_acceptor;
CREATE POLICY bound_invite_accept ON team_bound_invite FOR UPDATE TO athlyon_invite_acceptor
 USING(tenant_id=ctx_tenant() AND unit_id=ctx_unit() AND target_principal_id=ctx_actor() AND status='pending' AND expires_at>now())
 WITH CHECK(tenant_id=ctx_tenant() AND unit_id=ctx_unit() AND target_principal_id=ctx_actor() AND status='accepted'
 AND accepted_at=now() AND accepted_session_id=NULLIF(current_setting('athlyon.verified_session',true),'')::uuid
 AND EXISTS(SELECT 1 FROM principal p WHERE p.id=target_principal_id AND p.enabled)
 AND bound_invite_eligible(tenant_id,unit_id,profile_id,inviter_id,target_principal_id));
GRANT INSERT(tenant_id,id,unit_id,principal_id,role_name,profile_id) ON membership TO athlyon_invite_acceptor;
CREATE POLICY bound_invite_membership_insert ON membership FOR INSERT TO athlyon_invite_acceptor
 WITH CHECK(tenant_id=ctx_tenant() AND unit_id=ctx_unit() AND principal_id=ctx_actor() AND role_name='custom' AND enabled AND EXISTS(
 SELECT 1 FROM team_bound_invite i WHERE i.tenant_id=membership.tenant_id AND i.unit_id=membership.unit_id AND i.target_principal_id=membership.principal_id AND i.profile_id=membership.profile_id AND i.membership_id=membership.id AND i.status='accepted' AND i.accepted_at=now() AND i.accepted_session_id=NULLIF(current_setting('athlyon.verified_session',true),'')::uuid));
-- Deferred FK proves acceptance cannot commit without membership creation.
ALTER TABLE team_bound_invite ADD CONSTRAINT bound_invite_membership_fk FOREIGN KEY(tenant_id,membership_id) REFERENCES membership(tenant_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE TRIGGER audit_team_bound_invite AFTER INSERT OR UPDATE ON team_bound_invite FOR EACH ROW EXECUTE FUNCTION audit_write();

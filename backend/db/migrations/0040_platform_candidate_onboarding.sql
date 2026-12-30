-- Platform-only registration and administrative triage of synthetic candidates.
-- Intentionally no tenant/company/principal, CNPJ, contact, license or billing link.
SET search_path=athlyon_platform,pg_catalog;
CREATE TABLE candidate_onboarding(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 candidate_ref text NOT NULL UNIQUE CHECK(candidate_ref ~ '^DEMO-[A-Z0-9_-]{1,60}$' AND candidate_ref !~ '[[:cntrl:]]'),
 academy_name text NOT NULL CHECK(academy_name ~ '^Academia Exemplo( [A-Za-z0-9_-]{1,30}){0,3}$' AND length(academy_name)<=95 AND academy_name !~ '[[:cntrl:]]'),
 declared_units integer NOT NULL CHECK(declared_units BETWEEN 1 AND 1000),
 declared_students integer NOT NULL CHECK(declared_students BETWEEN 0 AND 1000000),
 max_students_per_unit integer NOT NULL CHECK(max_students_per_unit BETWEEN 0 AND 1000000),
 CHECK(max_students_per_unit<=declared_students AND declared_students::bigint<=declared_units::bigint*max_students_per_unit),
 registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 registered_by uuid NOT NULL REFERENCES admin_principal(id)
);
CREATE TABLE candidate_onboarding_history(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),candidate_id uuid NOT NULL REFERENCES candidate_onboarding(id),
 version integer NOT NULL CHECK(version BETWEEN 1 AND 3),
 state text NOT NULL CHECK(state IN('draft','pending_review','approved_fixture','rejected_fixture')),
 reason_code text NOT NULL CHECK(reason_code IN('registered','submitted','criteria_reviewed','scope_review_required','declined_fixture','incomplete_scope')),
 admin_id uuid NOT NULL REFERENCES admin_principal(id),occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(candidate_id,version)
);
CREATE INDEX candidate_onboarding_recent ON candidate_onboarding(registered_at DESC,id);
ALTER TABLE candidate_onboarding ENABLE ROW LEVEL SECURITY;ALTER TABLE candidate_onboarding FORCE ROW LEVEL SECURITY;
ALTER TABLE candidate_onboarding_history ENABLE ROW LEVEL SECURITY;ALTER TABLE candidate_onboarding_history FORCE ROW LEVEL SECURITY;
CREATE POLICY candidate_onboarding_read ON candidate_onboarding FOR SELECT TO athlyon_platform_admin USING(is_admin());
CREATE POLICY candidate_onboarding_insert ON candidate_onboarding FOR INSERT TO athlyon_platform_admin WITH CHECK(is_admin() AND EXISTS(SELECT 1 FROM admin_principal p WHERE p.id=registered_by AND p.auth_subject=ctx_subject() AND p.enabled));
CREATE POLICY candidate_onboarding_history_read ON candidate_onboarding_history FOR SELECT TO athlyon_platform_admin USING(is_admin());
CREATE POLICY candidate_onboarding_history_insert ON candidate_onboarding_history FOR INSERT TO athlyon_platform_admin WITH CHECK(is_admin() AND EXISTS(SELECT 1 FROM admin_principal p WHERE p.id=admin_id AND p.auth_subject=ctx_subject() AND p.enabled));
REVOKE ALL ON candidate_onboarding,candidate_onboarding_history FROM PUBLIC;
GRANT SELECT ON candidate_onboarding,candidate_onboarding_history TO athlyon_platform_admin;
GRANT INSERT(candidate_ref,academy_name,declared_units,declared_students,max_students_per_unit) ON candidate_onboarding TO athlyon_platform_admin;
GRANT INSERT(candidate_id,version,state,reason_code) ON candidate_onboarding_history TO athlyon_platform_admin;
CREATE FUNCTION candidate_onboarding_actor() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon_platform AS $$
BEGIN
 SELECT id INTO STRICT NEW.registered_by FROM admin_principal WHERE auth_subject=ctx_subject() AND enabled;
 RETURN NEW;
END $$;
CREATE FUNCTION candidate_onboarding_transition() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon_platform AS $$
DECLARE prior candidate_onboarding_history; n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('platform-candidate:'||NEW.candidate_id::text,0));
 SELECT max_students_per_unit INTO STRICT n FROM candidate_onboarding WHERE id=NEW.candidate_id;
 SELECT * INTO prior FROM candidate_onboarding_history WHERE candidate_id=NEW.candidate_id ORDER BY version DESC LIMIT 1;
 SELECT id INTO STRICT NEW.admin_id FROM admin_principal WHERE auth_subject=ctx_subject() AND enabled;
 NEW.occurred_at:=clock_timestamp();
 IF NEW.version<>coalesce(prior.version,0)+1 OR NOT coalesce((
 (prior.version IS NULL AND NEW.state='draft' AND NEW.reason_code='registered')
 OR (prior.state='draft' AND NEW.state='pending_review' AND NEW.reason_code='submitted')
 OR (prior.state='pending_review' AND NEW.state='approved_fixture' AND NEW.reason_code=CASE WHEN n>500 THEN 'scope_review_required' ELSE 'criteria_reviewed' END)
 OR (prior.state='pending_review' AND NEW.state='rejected_fixture' AND NEW.reason_code IN('declined_fixture','incomplete_scope'))
 ),false) THEN RAISE EXCEPTION 'Invalid candidate transition' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION candidate_onboarding_registered() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon_platform AS $$
BEGIN
 INSERT INTO candidate_onboarding_history(candidate_id,version,state,reason_code) VALUES(NEW.id,1,'draft','registered');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION candidate_onboarding_actor(),candidate_onboarding_transition(),candidate_onboarding_registered() FROM PUBLIC;
CREATE TRIGGER candidate_onboarding_actor BEFORE INSERT ON candidate_onboarding FOR EACH ROW EXECUTE FUNCTION candidate_onboarding_actor();
CREATE TRIGGER candidate_onboarding_transition BEFORE INSERT ON candidate_onboarding_history FOR EACH ROW EXECUTE FUNCTION candidate_onboarding_transition();
CREATE TRIGGER candidate_onboarding_registered AFTER INSERT ON candidate_onboarding FOR EACH ROW EXECUTE FUNCTION candidate_onboarding_registered();

-- Append-only administrative lifecycle evidence, not account or license activation.
SET search_path=athlyon_platform,pg_catalog;
GRANT USAGE ON SCHEMA athlyon TO athlyon_platform_admin;
GRANT SELECT(application_id,tenant_id,principal_id,membership_id) ON company_provisioning_fixture TO athlyon_platform_admin;
CREATE POLICY provisioning_lifecycle_admin_read ON company_provisioning_fixture FOR SELECT TO athlyon_platform_admin USING(is_admin());
GRANT SELECT(id,enabled) ON athlyon.principal TO athlyon_platform_admin;
GRANT SELECT(tenant_id,id,principal_id,enabled,role_name) ON athlyon.membership TO athlyon_platform_admin;
CREATE POLICY lifecycle_inactive_principal_read ON athlyon.principal FOR SELECT TO athlyon_platform_admin USING(athlyon_platform.is_admin() AND EXISTS(SELECT 1 FROM athlyon_platform.company_provisioning_fixture p WHERE p.principal_id=principal.id));
CREATE POLICY lifecycle_inactive_membership_read ON athlyon.membership FOR SELECT TO athlyon_platform_admin USING(athlyon_platform.is_admin() AND EXISTS(SELECT 1 FROM athlyon_platform.company_provisioning_fixture p WHERE p.tenant_id=membership.tenant_id AND p.membership_id=membership.id));
CREATE TABLE company_identity_event_fixture(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 application_id uuid NOT NULL REFERENCES company_provisioning_fixture(application_id),
 reviewer_id uuid NOT NULL REFERENCES admin_principal(id),
 request_key uuid NOT NULL, expected_version integer NOT NULL CHECK(expected_version BETWEEN 0 AND 99),
 sequence integer NOT NULL CHECK(sequence BETWEEN 1 AND 100),
 state text NOT NULL CHECK(state IN('invited','revoked','accepted','identity_reviewed','signature_pending','activation_pending')),
 previous_evidence_ref uuid, evidence_ref uuid NOT NULL UNIQUE,
 evidence_sha256 text NOT NULL UNIQUE CHECK(evidence_sha256 ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(application_id,request_key), UNIQUE(application_id,sequence)
);
ALTER TABLE company_identity_event_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_identity_event_fixture FORCE ROW LEVEL SECURITY;
REVOKE ALL ON company_identity_event_fixture FROM PUBLIC;
CREATE POLICY lifecycle_admin_read ON company_identity_event_fixture FOR SELECT TO athlyon_platform_admin USING(is_admin());
CREATE POLICY lifecycle_admin_insert ON company_identity_event_fixture FOR INSERT TO athlyon_platform_admin WITH CHECK(is_admin() AND EXISTS(SELECT 1 FROM admin_principal a WHERE a.id=reviewer_id AND a.auth_subject=ctx_subject() AND a.enabled));
GRANT SELECT ON company_identity_event_fixture TO athlyon_platform_admin;
GRANT INSERT(application_id,reviewer_id,request_key,expected_version,state,previous_evidence_ref,evidence_ref,evidence_sha256) ON company_identity_event_fixture TO athlyon_platform_admin;
CREATE FUNCTION validate_company_identity_event_fixture() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon_platform AS $$
DECLARE p record; previous company_identity_event_fixture%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('company-identity-lifecycle:'||NEW.application_id::text,0));
 IF NOT is_admin() OR NOT EXISTS(SELECT 1 FROM admin_principal a WHERE a.id=NEW.reviewer_id AND a.auth_subject=ctx_subject() AND a.enabled) THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
 SELECT pr.application_id,pr.tenant_id,pr.principal_id,pr.membership_id INTO p FROM company_provisioning_fixture pr
 JOIN company_application_assessment_fixture a ON a.application_id=pr.application_id AND a.outcome='approved_fixture' AND a.complete
 JOIN company_application_review_fixture r ON r.application_id=pr.application_id AND r.reviewer_id=a.reviewer_id AND r.decision=a.outcome AND r.company_checks_fixture_complete
 JOIN athlyon.principal pi ON pi.id=pr.principal_id AND NOT pi.enabled
 JOIN athlyon.membership m ON m.tenant_id=pr.tenant_id AND m.id=pr.membership_id AND m.principal_id=pr.principal_id AND m.role_name='owner' AND NOT m.enabled
 WHERE pr.application_id=NEW.application_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Persisted approval and inactive provisioned identity required' USING ERRCODE='23514'; END IF;
 SELECT * INTO previous FROM company_identity_event_fixture WHERE application_id=NEW.application_id ORDER BY sequence DESC LIMIT 1;
 IF NEW.expected_version<>coalesce(previous.sequence,0) OR NEW.previous_evidence_ref IS DISTINCT FROM previous.evidence_ref THEN RAISE EXCEPTION 'Version conflict' USING ERRCODE='23514'; END IF;
 IF NOT coalesce(((coalesce(previous.state,'provisioned') IN('provisioned','revoked') AND NEW.state='invited') OR (previous.state='invited' AND NEW.state IN('revoked','accepted')) OR (previous.state='accepted' AND NEW.state='identity_reviewed') OR (previous.state='identity_reviewed' AND NEW.state='signature_pending') OR (previous.state='signature_pending' AND NEW.state='activation_pending')),false) THEN RAISE EXCEPTION 'Invalid fixture transition' USING ERRCODE='23514'; END IF;
 NEW.sequence:=NEW.expected_version+1;
 RETURN NEW;
END $$;
CREATE TRIGGER identity_event_guard BEFORE INSERT ON company_identity_event_fixture FOR EACH ROW EXECUTE FUNCTION validate_company_identity_event_fixture();

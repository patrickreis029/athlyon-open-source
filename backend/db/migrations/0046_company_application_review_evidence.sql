-- Durable synthetic assessment details for 0043 only. No real registry/identity/
-- signature/account/login/trial/payment or external evidence verification.
SET search_path=athlyon_platform,pg_catalog;
CREATE TABLE company_application_assessment_fixture(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 application_id uuid NOT NULL REFERENCES company_application_fixture(id),
 reviewer_id uuid NOT NULL REFERENCES admin_principal(id),
 request_key uuid NOT NULL, sequence integer NOT NULL CHECK(sequence BETWEEN 1 AND 100),
 policy_version text NOT NULL CHECK(policy_version='company-review-fixture-v1'),
 application_fingerprint text NOT NULL CHECK(application_fingerprint ~ '^[a-f0-9]{64}$'),
 service_evidence_digest text NOT NULL CHECK(service_evidence_digest ~ '^[a-f0-9]{64}$'),
 application_db_hash text NOT NULL CHECK(application_db_hash ~ '^[a-f0-9]{64}$'),
 evidence_db_hash text NOT NULL CHECK(evidence_db_hash ~ '^[a-f0-9]{64}$'),
 checks jsonb NOT NULL CHECK(jsonb_typeof(checks)='array' AND jsonb_array_length(checks)<=7 AND octet_length(checks::text)<=8192),
 outcome text NOT NULL CHECK(outcome IN('assessment','approved_fixture','rejected_fixture')),
 reason_code text CHECK(reason_code IN('company_checks_fixture_complete','incomplete_fixture','not_eligible_fixture','unable_to_verify_fixture')),
 complete boolean NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((outcome='assessment' AND reason_code IS NULL) OR (outcome='approved_fixture' AND complete AND reason_code='company_checks_fixture_complete') OR
 (outcome='rejected_fixture' AND NOT complete AND reason_code IN('incomplete_fixture','not_eligible_fixture','unable_to_verify_fixture'))),
 UNIQUE(application_id,request_key),UNIQUE(application_id,sequence)
);
CREATE UNIQUE INDEX application_one_final_evidence ON company_application_assessment_fixture(application_id) WHERE outcome<>'assessment';
ALTER TABLE company_application_assessment_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_application_assessment_fixture FORCE ROW LEVEL SECURITY;
REVOKE ALL ON company_application_assessment_fixture FROM PUBLIC;
CREATE POLICY assessment_admin_read ON company_application_assessment_fixture FOR SELECT TO athlyon_platform_admin USING(is_admin());
CREATE POLICY assessment_admin_insert ON company_application_assessment_fixture FOR INSERT TO athlyon_platform_admin
 WITH CHECK(is_admin() AND EXISTS(SELECT 1 FROM admin_principal p WHERE p.id=reviewer_id AND p.auth_subject=ctx_subject() AND p.enabled));
GRANT SELECT ON company_application_assessment_fixture TO athlyon_platform_admin;
GRANT INSERT(application_id,reviewer_id,request_key,policy_version,application_fingerprint,service_evidence_digest,checks,outcome,reason_code) ON company_application_assessment_fixture TO athlyon_platform_admin;
CREATE FUNCTION validate_application_assessment_fixture() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon_platform AS $$
DECLARE a company_application_fixture%ROWTYPE; x jsonb; expected_source text; n integer; unavailable boolean:=false; divergent boolean:=false;
 ids text[]:=ARRAY[]::text[]; refs text[]:=ARRAY[]::text[]; digests text[]:=ARRAY[]::text[];
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('company-application-review:'||NEW.application_id::text,0));
 IF NOT is_admin() OR NOT EXISTS(SELECT 1 FROM admin_principal p WHERE p.id=NEW.reviewer_id AND p.auth_subject=ctx_subject() AND p.enabled) THEN RAISE EXCEPTION 'Review admin required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT a FROM company_application_fixture WHERE id=NEW.application_id;
 IF EXISTS(SELECT 1 FROM company_application_review_fixture WHERE application_id=NEW.application_id) THEN RAISE EXCEPTION 'Application already reviewed' USING ERRCODE='23514'; END IF;
 IF jsonb_typeof(NEW.checks)<>'array' OR jsonb_array_length(NEW.checks)>7 OR octet_length(NEW.checks::text)>8192 THEN RAISE EXCEPTION 'Invalid fixture checklist' USING ERRCODE='23514'; END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(NEW.checks) LOOP
  IF jsonb_typeof(x)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(x))<>5 OR NOT(x ?& ARRAY['checkId','source','result','evidenceRef','evidenceSha256']) OR EXISTS(SELECT 1 FROM jsonb_each(x) kv WHERE jsonb_typeof(kv.value)<>'string') THEN RAISE EXCEPTION 'Invalid check' USING ERRCODE='23514'; END IF;
  expected_source:=CASE x->>'checkId' WHEN 'registry_status' THEN 'fixture_registry' WHEN 'company_identity' THEN 'fixture_constitutive_document' WHEN 'company_address' THEN 'fixture_company_address' WHEN 'contact_channel' THEN 'fixture_contact_confirmation' WHEN 'representative_identity' THEN 'fixture_identity_confirmation' WHEN 'representation_powers' THEN 'fixture_authority_document' WHEN 'declared_scope' THEN 'fixture_scope_review' ELSE NULL END;
  IF expected_source IS NULL OR x->>'source'<>expected_source OR x->>'result' NOT IN('confirmed_fixture','divergent_fixture','unavailable_fixture') OR x->>'evidenceRef' !~ '^DEMO-[A-Z0-9_-]{1,70}$' OR x->>'evidenceSha256' !~ '^[a-f0-9]{64}$'
  OR x->>'checkId'=ANY(ids) OR x->>'evidenceRef'=ANY(refs) OR x->>'evidenceSha256'=ANY(digests) THEN RAISE EXCEPTION 'Distinct synthetic evidence required' USING ERRCODE='23514'; END IF;
  ids:=array_append(ids,x->>'checkId'); refs:=array_append(refs,x->>'evidenceRef'); digests:=array_append(digests,x->>'evidenceSha256');
  unavailable:=unavailable OR x->>'result'='unavailable_fixture'; divergent:=divergent OR x->>'result'='divergent_fixture';
 END LOOP;
 n:=cardinality(ids); NEW.complete:=n=7 AND NOT unavailable AND NOT divergent;
 IF NEW.outcome='assessment' THEN IF NEW.reason_code IS NOT NULL THEN RAISE EXCEPTION 'Assessment has no decision' USING ERRCODE='23514'; END IF;
 ELSIF NEW.outcome='approved_fixture' THEN IF NOT NEW.complete OR NEW.reason_code IS DISTINCT FROM 'company_checks_fixture_complete' THEN RAISE EXCEPTION 'Complete fixture checklist required' USING ERRCODE='23514'; END IF;
 ELSIF NEW.outcome='rejected_fixture' THEN IF NEW.complete OR NOT ((n<7 AND NEW.reason_code='incomplete_fixture') OR (unavailable AND NEW.reason_code='unable_to_verify_fixture') OR (divergent AND NEW.reason_code='not_eligible_fixture')) OR NEW.reason_code IS NULL THEN RAISE EXCEPTION 'Reason must match divergence' USING ERRCODE='23514'; END IF;
 ELSE RAISE EXCEPTION 'Invalid assessment outcome' USING ERRCODE='23514'; END IF;
 SELECT coalesce(max(sequence),0)+1 INTO NEW.sequence FROM company_application_assessment_fixture WHERE application_id=NEW.application_id;
 SELECT coalesce(jsonb_agg(value ORDER BY value->>'checkId'),'[]'::jsonb) INTO NEW.checks FROM jsonb_array_elements(NEW.checks);
 -- The DB hash is a separate canonicalization of the actual stored source,
 -- not a claim the application-side SHA was verified by the database.
 NEW.application_db_hash:=encode(sha256(convert_to(jsonb_build_object('id',a.id,'cnpj',a.cnpj,'legalName',a.legal_name,'tradeName',a.trade_name,'addressLine',a.address_line,'city',a.city,'region',a.region,'postalCode',a.postal_code,'contactEmail',a.contact_email,'representativeName',a.representative_name,'representativeRole',a.representative_role,'declaredUnits',a.declared_units,'noticeVersion',a.notice_version,'consentAcknowledged',a.consent_acknowledged,'submittedAt',to_char(a.submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text,'UTF8')),'hex');
 NEW.evidence_db_hash:=encode(sha256(convert_to(jsonb_build_object('policyVersion',NEW.policy_version,'applicationDbHash',NEW.application_db_hash,'checks',NEW.checks)::text,'UTF8')),'hex');
 RETURN NEW;
END $$;
CREATE TRIGGER application_assessment_guard BEFORE INSERT ON company_application_assessment_fixture FOR EACH ROW EXECUTE FUNCTION validate_application_assessment_fixture();
CREATE FUNCTION application_review_evidence_required() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon_platform AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('company-application-review:'||NEW.application_id::text,0));
 IF NOT EXISTS(SELECT 1 FROM company_application_assessment_fixture e WHERE e.application_id=NEW.application_id AND e.reviewer_id=NEW.reviewer_id AND e.outcome=NEW.decision AND e.reason_code=NEW.reason_code AND e.complete=NEW.company_checks_fixture_complete) THEN
  RAISE EXCEPTION 'Matching persisted fixture review evidence required' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER application_review_evidence_guard BEFORE INSERT ON company_application_review_fixture FOR EACH ROW EXECUTE FUNCTION application_review_evidence_required();
CREATE FUNCTION application_final_evidence_requires_decision() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon_platform AS $$
BEGIN
 IF NEW.outcome<>'assessment' AND NOT EXISTS(SELECT 1 FROM company_application_review_fixture r WHERE r.application_id=NEW.application_id AND r.reviewer_id=NEW.reviewer_id AND r.decision=NEW.outcome AND r.reason_code=NEW.reason_code AND r.company_checks_fixture_complete=NEW.complete) THEN RAISE EXCEPTION 'Final evidence must commit with decision' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER application_final_evidence_atomic AFTER INSERT ON company_application_assessment_fixture DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION application_final_evidence_requires_decision();
REVOKE ALL ON FUNCTION validate_application_assessment_fixture(),application_review_evidence_required(),application_final_evidence_requires_decision() FROM PUBLIC;

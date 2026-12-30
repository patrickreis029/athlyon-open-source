-- Immutable contractual policy versions and document snapshots, fixture only.
-- No real signature, charge, refund, enforcement or legal approval.
SET search_path=athlyon,pg_catalog;
CREATE TABLE contract_term_version(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 plan_id uuid NOT NULL,version integer NOT NULL DEFAULT 1 CHECK(version>0),
 policy jsonb NOT NULL CHECK(jsonb_typeof(policy)='object'),document_hash text NOT NULL CHECK(document_hash ~ '^[a-f0-9]{64}$'),
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,plan_id,version),UNIQUE(tenant_id,unit_id,plan_id,id),
 FOREIGN KEY(tenant_id,unit_id,plan_id) REFERENCES plan(tenant_id,unit_id,id)
);
CREATE TABLE enrollment_contract_term(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 enrollment_id uuid NOT NULL,plan_id uuid NOT NULL,term_version_id uuid NOT NULL,
 document jsonb NOT NULL CHECK(jsonb_typeof(document)='object'),document_hash text NOT NULL CHECK(document_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id), UNIQUE(tenant_id,unit_id,enrollment_id),
 FOREIGN KEY(tenant_id,unit_id,enrollment_id) REFERENCES enrollment(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,plan_id,term_version_id) REFERENCES contract_term_version(tenant_id,unit_id,plan_id,id)
);
CREATE TABLE contract_term_acceptance(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 enrollment_id uuid NOT NULL,acceptance_ref text NOT NULL CHECK(acceptance_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 document_hash text NOT NULL CHECK(document_hash ~ '^[a-f0-9]{64}$'),
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,enrollment_id),UNIQUE(tenant_id,unit_id,acceptance_ref),
 FOREIGN KEY(tenant_id,unit_id,enrollment_id) REFERENCES enrollment_contract_term(tenant_id,unit_id,enrollment_id)
);
ALTER TABLE contract_term_version ENABLE ROW LEVEL SECURITY;ALTER TABLE contract_term_version FORCE ROW LEVEL SECURITY;
ALTER TABLE enrollment_contract_term ENABLE ROW LEVEL SECURITY;ALTER TABLE enrollment_contract_term FORCE ROW LEVEL SECURITY;
ALTER TABLE contract_term_acceptance ENABLE ROW LEVEL SECURITY;ALTER TABLE contract_term_acceptance FORCE ROW LEVEL SECURITY;
CREATE POLICY terms_read ON contract_term_version FOR SELECT TO athlyon_app,athlyon_domain USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY terms_publish ON contract_term_version FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
CREATE POLICY contract_snapshot_read ON enrollment_contract_term FOR SELECT TO athlyon_app,athlyon_domain USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY terms_acceptance_read ON contract_term_acceptance FOR SELECT TO athlyon_app,athlyon_domain USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY terms_acceptance_insert ON contract_term_acceptance FOR INSERT TO athlyon_app,athlyon_domain WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
CREATE ROLE athlyon_contract_snapshot_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_contract_snapshot_writer;
GRANT EXECUTE ON FUNCTION ctx_tenant(),ctx_unit() TO athlyon_contract_snapshot_writer;
CREATE POLICY snapshot_writer_term_read ON contract_term_version FOR SELECT TO athlyon_contract_snapshot_writer USING(tenant_id=ctx_tenant() AND unit_id=ctx_unit());
CREATE POLICY snapshot_writer_insert ON enrollment_contract_term FOR INSERT TO athlyon_contract_snapshot_writer WITH CHECK(tenant_id=ctx_tenant() AND unit_id=ctx_unit());
REVOKE ALL ON contract_term_version,enrollment_contract_term,contract_term_acceptance FROM PUBLIC;
GRANT SELECT ON contract_term_version,enrollment_contract_term,contract_term_acceptance TO athlyon_app,athlyon_domain;
GRANT INSERT(tenant_id,unit_id,plan_id,policy) ON contract_term_version TO athlyon_app;
GRANT SELECT ON contract_term_version TO athlyon_contract_snapshot_writer;
GRANT INSERT ON enrollment_contract_term TO athlyon_contract_snapshot_writer;
GRANT INSERT(tenant_id,unit_id,enrollment_id,acceptance_ref,document_hash) ON contract_term_acceptance TO athlyon_app,athlyon_domain;
CREATE FUNCTION contract_terms_lock(t uuid,u uuid,p uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Contract terms require read committed' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(t::text||':'||p::text,0));
END $$;
REVOKE ALL ON FUNCTION contract_terms_lock(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION contract_terms_lock(uuid,uuid,uuid) TO athlyon_app,athlyon_domain,athlyon_contract_snapshot_writer;
CREATE FUNCTION contract_terms_publish() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE x jsonb; k text; v numeric; plan_row plan;
BEGIN
 IF NOT can_unit(NEW.tenant_id,NEW.unit_id,'identity.link') OR NEW.actor_id<>ctx_actor() THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 PERFORM contract_terms_lock(NEW.tenant_id,NEW.unit_id,NEW.plan_id);
 SELECT * INTO STRICT plan_row FROM plan WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.plan_id AND status='active';
 x:=NEW.policy;
 IF (SELECT count(*) FROM jsonb_object_keys(x))<>19 OR NOT(x ?& ARRAY['title','rights','duties','conduct','durationDays','modalities','unitScope','renewal','initialFeeMinor','discountMinor','loyaltyDays','noticeDays','freezeAllowed','freezeMaxDays','cancellationRule','cancellationFixedMinor','cancellationBasisPoints','hypothetical','legalReviewPending']) THEN RAISE EXCEPTION 'Invalid term fields' USING ERRCODE='23514'; END IF;
 FOREACH k IN ARRAY ARRAY['title','rights','duties','conduct'] LOOP
  IF jsonb_typeof(x->k)<>'string' OR length(trim(x->>k)) NOT BETWEEN 1 AND (CASE WHEN k='title' THEN 100 ELSE 1000 END) THEN RAISE EXCEPTION 'Invalid synthetic term text' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF jsonb_typeof(x->'modalities')<>'array' OR jsonb_array_length(x->'modalities') NOT BETWEEN 1 AND 10 OR EXISTS(SELECT 1 FROM jsonb_array_elements(x->'modalities') j WHERE jsonb_typeof(j)<>'string' OR length(trim(j#>>'{}')) NOT BETWEEN 1 AND 60) THEN RAISE EXCEPTION 'Invalid modalities' USING ERRCODE='23514'; END IF;
 IF x->>'unitScope' IS DISTINCT FROM 'home_unit' OR coalesce(x->>'renewal','') NOT IN ('none','manual','recurring_fixture') OR coalesce(x->>'cancellationRule','') NOT IN('none','fixed','proportional') OR x->'hypothetical'<>'true'::jsonb OR x->'legalReviewPending'<>'true'::jsonb OR jsonb_typeof(x->'freezeAllowed')<>'boolean' THEN RAISE EXCEPTION 'Invalid fixture policy' USING ERRCODE='23514'; END IF;
 FOREACH k IN ARRAY ARRAY['initialFeeMinor','discountMinor','loyaltyDays','noticeDays','cancellationFixedMinor','cancellationBasisPoints','durationDays','freezeMaxDays'] LOOP
  IF k IN('durationDays','freezeMaxDays') AND x->k='null'::jsonb THEN CONTINUE; END IF;
  IF jsonb_typeof(x->k)<>'number' THEN RAISE EXCEPTION 'Invalid policy number' USING ERRCODE='23514'; END IF;
  v:=(x->>k)::numeric;
  IF v<>trunc(v) OR v<(CASE WHEN k IN('durationDays','freezeMaxDays') THEN 1 ELSE 0 END) OR v>(CASE WHEN k='cancellationBasisPoints' THEN 10000 WHEN k='freezeMaxDays' THEN 365 WHEN k IN('durationDays','loyaltyDays','noticeDays') THEN 3660 ELSE 100000000 END) THEN RAISE EXCEPTION 'Policy number outside supported bounds' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF ((x->>'freezeAllowed')::boolean) <> (x->'freezeMaxDays'<>'null'::jsonb) OR ((x->'durationDays')<>'null'::jsonb AND (x->>'loyaltyDays')::int>(x->>'durationDays')::int) THEN RAISE EXCEPTION 'Invalid term duration or freeze' USING ERRCODE='23514'; END IF;
 IF (x->>'cancellationRule'='none' AND ((x->>'cancellationFixedMinor')::int<>0 OR (x->>'cancellationBasisPoints')::int<>0)) OR
 (x->>'cancellationRule'='fixed' AND ((x->>'cancellationFixedMinor')::int<=0 OR (x->>'cancellationBasisPoints')::int<>0 OR (x->>'loyaltyDays')::int<=0)) OR
 (x->>'cancellationRule'='proportional' AND ((x->>'cancellationFixedMinor')::int<>0 OR (x->>'cancellationBasisPoints')::int<=0 OR (x->>'loyaltyDays')::int<=0)) THEN RAISE EXCEPTION 'Invalid hypothetical cancellation rule' USING ERRCODE='23514'; END IF;
 IF (x->>'discountMinor')::numeric>plan_row.amount_minor OR (x->>'renewal'='recurring_fixture' AND plan_row.contract_type<>'recurring') THEN RAISE EXCEPTION 'Policy does not match catalog plan' USING ERRCODE='23514'; END IF;
 SELECT coalesce(max(version),0)+1 INTO NEW.version FROM contract_term_version WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND plan_id=NEW.plan_id;
 NEW.document_hash:=encode(sha256(convert_to(x::text,'UTF8')),'hex');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION contract_terms_publish() FROM PUBLIC;
CREATE TRIGGER contract_terms_publish BEFORE INSERT ON contract_term_version FOR EACH ROW EXECUTE FUNCTION contract_terms_publish();
CREATE FUNCTION capture_enrollment_terms() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,athlyon AS $$
DECLARE t contract_term_version; d jsonb;
BEGIN
 -- Only reads current scope; legacy enrollments with no model keep no document.
 PERFORM contract_terms_lock(NEW.tenant_id,NEW.unit_id,NEW.plan_id);
 SELECT * INTO t FROM contract_term_version WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND plan_id=NEW.plan_id ORDER BY version DESC LIMIT 1;
 IF NOT FOUND THEN RETURN NEW; END IF;
 d:=jsonb_build_object('schemaVersion',1,'synthetic',true,'enrollmentId',NEW.id,'studentId',NEW.student_id,'unitId',NEW.unit_id,'planId',NEW.plan_id,'planVersion',NEW.plan_version,'termId',t.id,'termVersion',t.version,'priceMinor',NEW.amount_minor_snapshot,'period',NEW.period_snapshot,'contractType',NEW.contract_type_snapshot,'capacity',NEW.capacity_snapshot,'entryLimit',NEW.entry_limit_snapshot,'entryPeriod',NEW.entry_period_snapshot,'scheduleDays',NEW.schedule_days_snapshot,'scheduleStart',NEW.schedule_start_snapshot,'scheduleEnd',NEW.schedule_end_snapshot,'policy',t.policy);
 INSERT INTO enrollment_contract_term(tenant_id,unit_id,enrollment_id,plan_id,term_version_id,document,document_hash)
 VALUES(NEW.tenant_id,NEW.unit_id,NEW.id,NEW.plan_id,t.id,d,encode(sha256(convert_to(d::text,'UTF8')),'hex'));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION capture_enrollment_terms() FROM PUBLIC;
ALTER FUNCTION capture_enrollment_terms() OWNER TO athlyon_contract_snapshot_writer;
CREATE TRIGGER snapshot_enrollment_contract AFTER INSERT ON enrollment FOR EACH ROW EXECUTE FUNCTION capture_enrollment_terms();
CREATE FUNCTION contract_term_acceptance_check() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE actual text; s text;
BEGIN
 IF NOT can_unit(NEW.tenant_id,NEW.unit_id,'identity.link') OR NEW.actor_id<>ctx_actor() THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 SELECT document_hash INTO STRICT actual FROM enrollment_contract_term WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND enrollment_id=NEW.enrollment_id;
 SELECT status INTO STRICT s FROM enrollment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.enrollment_id;
 IF NEW.document_hash<>actual OR s<>'pending_contract' THEN RAISE EXCEPTION 'Acceptance requires current pending snapshot' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION contract_term_acceptance_check() FROM PUBLIC;
CREATE TRIGGER contract_acceptance_check BEFORE INSERT ON contract_term_acceptance FOR EACH ROW EXECUTE FUNCTION contract_term_acceptance_check();
CREATE TRIGGER audit_contract_term_version AFTER INSERT ON contract_term_version FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_enrollment_contract_term AFTER INSERT ON enrollment_contract_term FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_contract_term_acceptance AFTER INSERT ON contract_term_acceptance FOR EACH ROW EXECUTE FUNCTION audit_write();

-- Direct signing of a newly captured document cannot bypass its acceptance.
-- Old enrollments lacking a snapshot keep the previous fixture lifecycle.
CREATE FUNCTION contract_snapshot_sign_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE h text;
BEGIN
 IF NEW.status='signed' THEN
 SELECT document_hash INTO h FROM enrollment_contract_term WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND enrollment_id=NEW.enrollment_id;
 IF FOUND AND NOT EXISTS(SELECT 1 FROM contract_term_acceptance a WHERE a.tenant_id=NEW.tenant_id AND a.unit_id=NEW.unit_id AND a.enrollment_id=NEW.enrollment_id AND a.document_hash=h AND a.acceptance_ref=NEW.acceptance_ref)
 THEN RAISE EXCEPTION 'Matching synthetic document acceptance required' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION contract_snapshot_sign_guard() FROM PUBLIC;
CREATE TRIGGER contract_snapshot_sign_guard BEFORE INSERT OR UPDATE ON contract FOR EACH ROW EXECUTE FUNCTION contract_snapshot_sign_guard();

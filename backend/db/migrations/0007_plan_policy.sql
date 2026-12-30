-- Local commercial policy metadata and snapshot. No hardware/admission,
-- recurring payment motor or usage registry is included in this migration.
SET search_path=athlyon,pg_catalog;
ALTER TABLE plan ADD COLUMN contract_type text NOT NULL DEFAULT 'fixed_term' CHECK(contract_type IN('fixed_term','recurring','package','day_pass'));
ALTER TABLE plan ADD COLUMN max_enrollments integer CHECK(max_enrollments BETWEEN 1 AND 100000);
ALTER TABLE plan ADD COLUMN entry_limit integer CHECK(entry_limit BETWEEN 1 AND 100000);
ALTER TABLE plan ADD COLUMN entry_period text CHECK(entry_period IN('day','week','month'));
ALTER TABLE plan ADD COLUMN schedule_days smallint[] NOT NULL DEFAULT ARRAY[1,2,3,4,5,6,7]::smallint[]
 CHECK(cardinality(schedule_days) BETWEEN 1 AND 7 AND array_position(schedule_days,NULL) IS NULL AND schedule_days <@ ARRAY[1,2,3,4,5,6,7]::smallint[]);
ALTER TABLE plan ADD COLUMN schedule_start time without time zone;
ALTER TABLE plan ADD COLUMN schedule_end time without time zone;
ALTER TABLE plan ADD CONSTRAINT plan_entry_pair CHECK((entry_limit IS NULL)=(entry_period IS NULL));
ALTER TABLE plan ADD CONSTRAINT plan_schedule_pair CHECK((schedule_start IS NULL AND schedule_end IS NULL) OR (schedule_start IS NOT NULL AND schedule_end IS NOT NULL AND schedule_end>schedule_start));
ALTER TABLE enrollment ADD COLUMN contract_type_snapshot text NOT NULL DEFAULT 'fixed_term';
ALTER TABLE enrollment ADD COLUMN capacity_snapshot integer;
ALTER TABLE enrollment ADD COLUMN entry_limit_snapshot integer;
ALTER TABLE enrollment ADD COLUMN entry_period_snapshot text;
ALTER TABLE enrollment ADD COLUMN schedule_days_snapshot smallint[] NOT NULL DEFAULT ARRAY[1,2,3,4,5,6,7]::smallint[];
ALTER TABLE enrollment ADD COLUMN schedule_start_snapshot time without time zone;
ALTER TABLE enrollment ADD COLUMN schedule_end_snapshot time without time zone;
-- Preserve pre-existing enrollments as originally unlimited/all-days; do not
-- retroactively copy mutable plan terms. Their original type was fixed-term.
GRANT INSERT(contract_type,max_enrollments,entry_limit,entry_period,schedule_days,schedule_start,schedule_end),
 UPDATE(contract_type,max_enrollments,entry_limit,entry_period,schedule_days,schedule_start,schedule_end) ON plan TO athlyon_app;

-- Capacity counts draft/pending/active/frozen until terminal cancellation or
-- expiry. Serialize same-plan capacity operations with transaction-local lock;
-- contract requires READ COMMITTED for fresh count visibility. PGlite proves
-- functional capacity enforcement, not multi-session concurrency load.
CREATE FUNCTION plan_policy_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 DECLARE p record; occupied bigint;
 BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Capacity operation requires read committed' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text||':'||NEW.plan_id::text,0));
 SELECT * INTO STRICT p FROM plan WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.plan_id;
 SELECT count(*) INTO occupied FROM enrollment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND plan_id=NEW.plan_id AND status NOT IN('cancelled','expired');
 IF p.max_enrollments IS NOT NULL AND occupied>=p.max_enrollments THEN RAISE EXCEPTION 'Plan capacity exhausted' USING ERRCODE='23514'; END IF;
 NEW.contract_type_snapshot:=p.contract_type; NEW.capacity_snapshot:=p.max_enrollments; NEW.entry_limit_snapshot:=p.entry_limit;
 NEW.entry_period_snapshot:=p.entry_period; NEW.schedule_days_snapshot:=p.schedule_days;
 NEW.schedule_start_snapshot:=p.schedule_start; NEW.schedule_end_snapshot:=p.schedule_end;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION plan_policy_snapshot() FROM PUBLIC;
CREATE TRIGGER enrollment_policy_snapshot BEFORE INSERT ON enrollment FOR EACH ROW EXECUTE FUNCTION plan_policy_snapshot();

CREATE FUNCTION validate_plan_capacity() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Capacity operation requires read committed' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text||':'||NEW.id::text,0));
 IF NEW.max_enrollments IS NOT NULL AND NEW.max_enrollments<
 (SELECT count(*) FROM enrollment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND plan_id=NEW.id AND status NOT IN('cancelled','expired'))
 THEN RAISE EXCEPTION 'Capacity below existing reservations' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION validate_plan_capacity() FROM PUBLIC;
CREATE TRIGGER plan_capacity_validate BEFORE UPDATE ON plan FOR EACH ROW EXECUTE FUNCTION validate_plan_capacity();

CREATE FUNCTION policy_schedule_allowed(p_tenant uuid,p_unit uuid,p_enrollment uuid,p_at timestamptz) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT EXISTS(SELECT 1 FROM enrollment e JOIN unit u ON (e.tenant_id,e.unit_id)=(u.tenant_id,u.id)
 WHERE e.tenant_id=p_tenant AND e.unit_id=p_unit AND e.id=p_enrollment
 AND extract(isodow FROM p_at AT TIME ZONE u.timezone)::smallint=ANY(e.schedule_days_snapshot)
 AND (e.schedule_start_snapshot IS NULL OR ((p_at AT TIME ZONE u.timezone)::time>=e.schedule_start_snapshot AND (p_at AT TIME ZONE u.timezone)::time<e.schedule_end_snapshot)))
 $$;
REVOKE ALL ON FUNCTION policy_schedule_allowed(uuid,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION policy_schedule_allowed(uuid,uuid,uuid,timestamptz) TO athlyon_app,athlyon_domain;
-- Preview only: caller's hypothetical usage is not proof of entry. Actual
-- effective access remains fail-closed for configured limits until a trusted,
-- atomic usage registry exists. Unit entitlement remains home-unit-only.
CREATE FUNCTION policy_usage_preview(p_tenant uuid,p_unit uuid,p_enrollment uuid,p_at timestamptz,p_used integer) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT p_used>=0 AND policy_schedule_allowed(p_tenant,p_unit,p_enrollment,p_at)
 AND EXISTS(SELECT 1 FROM enrollment e WHERE e.tenant_id=p_tenant AND e.unit_id=p_unit AND e.id=p_enrollment
 AND (e.entry_limit_snapshot IS NULL OR p_used<e.entry_limit_snapshot))
 $$;
REVOKE ALL ON FUNCTION policy_usage_preview(uuid,uuid,uuid,timestamptz,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION policy_usage_preview(uuid,uuid,uuid,timestamptz,integer) TO athlyon_app;
CREATE OR REPLACE FUNCTION effective_access(p_tenant uuid,p_unit uuid,p_entitlement uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT EXISTS(SELECT 1 FROM entitlement x
 JOIN enrollment e ON (e.tenant_id,e.unit_id,e.id)=(x.tenant_id,x.unit_id,x.enrollment_id)
 JOIN student s ON (s.tenant_id,s.id)=(e.tenant_id,e.student_id)
 JOIN invoice i ON (i.tenant_id,i.unit_id,i.id)=(x.tenant_id,x.unit_id,x.invoice_id)
 WHERE x.tenant_id=p_tenant AND x.unit_id=p_unit AND x.id=p_entitlement
 AND s.status='registered' AND NOT s.access_blocked
 AND e.status='active' AND x.status='active' AND i.status='paid'
 AND x.valid_from<=now() AND now()<x.valid_until
 AND e.starts_on<=current_date AND (e.ends_on IS NULL OR e.ends_on>=current_date)
 AND e.entry_limit_snapshot IS NULL AND policy_schedule_allowed(e.tenant_id,e.unit_id,e.id,now())
 AND EXISTS(SELECT 1 FROM contract c WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed'))
 $$;
CREATE FUNCTION plan_policy_owner_only() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 BEGIN
 IF TG_OP='INSERT' THEN
 IF NEW.contract_type='fixed_term' AND NEW.max_enrollments IS NULL AND NEW.entry_limit IS NULL
 AND NEW.entry_period IS NULL AND NEW.schedule_days=ARRAY[1,2,3,4,5,6,7]::smallint[] AND NEW.schedule_start IS NULL AND NEW.schedule_end IS NULL THEN RETURN NEW; END IF;
 ELSE
 IF ROW(NEW.contract_type,NEW.max_enrollments,NEW.entry_limit,NEW.entry_period,NEW.schedule_days,NEW.schedule_start,NEW.schedule_end)
 IS NOT DISTINCT FROM ROW(OLD.contract_type,OLD.max_enrollments,OLD.entry_limit,OLD.entry_period,OLD.schedule_days,OLD.schedule_start,OLD.schedule_end) THEN RETURN NEW; END IF;
 END IF;
 IF NOT can_unit(NEW.tenant_id,NEW.unit_id,'identity.link') THEN RAISE EXCEPTION 'Owner required for configurable policy' USING ERRCODE='42501'; END IF;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION plan_policy_owner_only() FROM PUBLIC;
CREATE TRIGGER plan_policy_owner_only BEFORE INSERT OR UPDATE ON plan FOR EACH ROW EXECUTE FUNCTION plan_policy_owner_only();

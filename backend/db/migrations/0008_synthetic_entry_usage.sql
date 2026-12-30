-- LOCAL SYNTHETIC COUNTER ONLY. These records never represent real admission
-- or control a device. No external endpoint, hardware credential or command.
SET search_path=athlyon,pg_catalog;
ALTER TABLE entitlement ADD CONSTRAINT entitlement_usage_fk_target UNIQUE(tenant_id,unit_id,enrollment_id,id);
CREATE TABLE synthetic_entry_event(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),unit_id uuid NOT NULL,
 enrollment_id uuid NOT NULL,entitlement_id uuid NOT NULL,
 event_ref text NOT NULL CHECK(length(trim(event_ref)) BETWEEN 1 AND 100),
 kind text NOT NULL CHECK(kind IN('confirmed_entry','exit','decision','denied')),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,event_ref),
 FOREIGN KEY(tenant_id,unit_id,enrollment_id,entitlement_id) REFERENCES entitlement(tenant_id,unit_id,enrollment_id,id)
);
CREATE INDEX synthetic_confirmed_usage_by_period ON synthetic_entry_event(tenant_id,unit_id,enrollment_id,occurred_at) WHERE kind='confirmed_entry';
ALTER TABLE synthetic_entry_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE synthetic_entry_event FORCE ROW LEVEL SECURITY;
CREATE POLICY synthetic_entry_owner_read ON synthetic_entry_event FOR SELECT TO athlyon_app,athlyon_domain
 USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY synthetic_entry_domain_insert ON synthetic_entry_event FOR INSERT TO athlyon_domain
 WITH CHECK(can_unit(tenant_id,unit_id,'domain.simulate'));
REVOKE ALL ON synthetic_entry_event FROM PUBLIC;
GRANT SELECT ON synthetic_entry_event TO athlyon_app,athlyon_domain;
GRANT INSERT(tenant_id,unit_id,enrollment_id,entitlement_id,event_ref,kind) ON synthetic_entry_event TO athlyon_domain;

-- Civil calendar period in the unit timezone. Weeks begin Monday; months
-- begin on day 1; comparison uses half-open timestamptz bounds. The count
-- measures confirmed synthetic entries (not distinct days).
CREATE FUNCTION synthetic_period_count(p_tenant uuid,p_unit uuid,p_enrollment uuid,p_at timestamptz) RETURNS bigint LANGUAGE sql STABLE SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT count(x.id) FROM enrollment e JOIN unit u ON (e.tenant_id,e.unit_id)=(u.tenant_id,u.id)
 CROSS JOIN LATERAL (
 SELECT date_trunc(CASE e.entry_period_snapshot WHEN 'day' THEN 'day' WHEN 'week' THEN 'week' WHEN 'month' THEN 'month' ELSE 'day' END,p_at AT TIME ZONE u.timezone) local_start,
 CASE e.entry_period_snapshot WHEN 'day' THEN interval '1 day' WHEN 'week' THEN interval '1 week' WHEN 'month' THEN interval '1 month' ELSE interval '1 day' END local_duration
 ) p
 LEFT JOIN synthetic_entry_event x ON x.tenant_id=e.tenant_id AND x.unit_id=e.unit_id AND x.enrollment_id=e.id
 AND x.kind='confirmed_entry' AND x.occurred_at >= (p.local_start AT TIME ZONE u.timezone)
 AND x.occurred_at < ((p.local_start+p.local_duration) AT TIME ZONE u.timezone)
 WHERE e.tenant_id=p_tenant AND e.unit_id=p_unit AND e.id=p_enrollment AND e.entry_limit_snapshot IS NOT NULL
 AND can_unit(e.tenant_id,e.unit_id,'identity.link') GROUP BY e.id
 $$;
REVOKE ALL ON FUNCTION synthetic_period_count(uuid,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION synthetic_period_count(uuid,uuid,uuid,timestamptz) TO athlyon_app,athlyon_domain;

-- Local owner view: eligibility against synthetic usage only. Without
-- permission to read the counter, configured limits still fail closed.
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
 AND (e.entry_limit_snapshot IS NULL OR synthetic_period_count(e.tenant_id,e.unit_id,e.id,now())<e.entry_limit_snapshot)
 AND policy_schedule_allowed(e.tenant_id,e.unit_id,e.id,now())
 AND EXISTS(SELECT 1 FROM contract c WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed'))
 $$;
CREATE FUNCTION synthetic_usage_validate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 BEGIN
 IF current_user<>'athlyon_domain' OR NOT can_unit(NEW.tenant_id,NEW.unit_id,'domain.simulate') THEN
 RAISE EXCEPTION 'Synthetic domain context required' USING ERRCODE='42501'; END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Usage simulation requires read committed' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM entitlement x WHERE x.tenant_id=NEW.tenant_id AND x.unit_id=NEW.unit_id AND x.enrollment_id=NEW.enrollment_id AND x.id=NEW.entitlement_id) THEN
 RAISE EXCEPTION 'Entitlement not available in scoped fixture' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('synthetic-usage:'||NEW.tenant_id::text||':'||NEW.enrollment_id::text,0));
 IF NEW.kind='confirmed_entry' AND NOT effective_access(NEW.tenant_id,NEW.unit_id,NEW.entitlement_id) THEN
 RAISE EXCEPTION 'Synthetic entry not eligible' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION synthetic_usage_validate() FROM PUBLIC;
CREATE TRIGGER synthetic_usage_validate BEFORE INSERT ON synthetic_entry_event FOR EACH ROW EXECUTE FUNCTION synthetic_usage_validate();
CREATE TRIGGER audit_synthetic_entry AFTER INSERT ON synthetic_entry_event FOR EACH ROW EXECUTE FUNCTION audit_write();
-- Idempotent local record: replay is checked under the same enrollment lock
-- before INSERT and before eligibility, so a replay after the cap is reached
-- returns the earlier record rather than recording another entry.
CREATE FUNCTION record_synthetic_entry(p_tenant uuid,p_unit uuid,p_entitlement uuid,p_event_ref text,p_kind text)
 RETURNS synthetic_entry_event LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE eid uuid; prior synthetic_entry_event;
 BEGIN
 IF current_user<>'athlyon_domain' OR NOT can_unit(p_tenant,p_unit,'domain.simulate') THEN
 RAISE EXCEPTION 'Synthetic domain context required' USING ERRCODE='42501'; END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Usage simulation requires read committed' USING ERRCODE='23514'; END IF;
 SELECT enrollment_id INTO STRICT eid FROM entitlement WHERE tenant_id=p_tenant AND unit_id=p_unit AND id=p_entitlement;
 PERFORM pg_advisory_xact_lock(hashtextextended('synthetic-usage:'||p_tenant::text||':'||eid::text,0));
 SELECT * INTO prior FROM synthetic_entry_event WHERE tenant_id=p_tenant AND event_ref=p_event_ref;
 IF FOUND THEN
 IF prior.unit_id<>p_unit OR prior.entitlement_id<>p_entitlement OR prior.kind<>p_kind THEN RAISE EXCEPTION 'Synthetic event reference conflict' USING ERRCODE='23505'; END IF;
 RETURN prior;
 END IF;
 INSERT INTO synthetic_entry_event(tenant_id,unit_id,enrollment_id,entitlement_id,event_ref,kind)
 VALUES(p_tenant,p_unit,eid,p_entitlement,p_event_ref,p_kind) RETURNING * INTO prior;
 RETURN prior;
 END $$;
REVOKE ALL ON FUNCTION record_synthetic_entry(uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_synthetic_entry(uuid,uuid,uuid,text,text) TO athlyon_domain;

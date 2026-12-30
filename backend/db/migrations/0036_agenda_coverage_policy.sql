-- Local fixture, opt-in per newly created class; session snapshot is immutable.
-- Legacy classes/sessions remain open. No credit consumption or physical access.
SET search_path=athlyon,pg_catalog;
ALTER TABLE agenda_class ADD COLUMN coverage_required boolean NOT NULL DEFAULT false;
ALTER TABLE agenda_session ADD COLUMN coverage_required boolean NOT NULL DEFAULT false;
GRANT INSERT(coverage_required) ON agenda_class TO athlyon_app;
CREATE FUNCTION agenda_session_coverage_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
BEGIN
 SELECT coverage_required INTO STRICT NEW.coverage_required FROM agenda_class
 WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.class_id;
 RETURN NEW;
END $$;
CREATE TRIGGER agenda_session_policy_snapshot BEFORE INSERT ON agenda_session FOR EACH ROW EXECUTE FUNCTION agenda_session_coverage_snapshot();
REVOKE ALL ON FUNCTION agenda_session_coverage_snapshot() FROM PUBLIC;

-- 0003 enforces at commit that an active entitlement references its own paid
-- invoice, active enrollment, and signed contract; 0001 composite FK binds the
-- invoice to the same enrollment. Reception can inspect the entitlement and
-- accepted contract via existing RLS, without reading invoices or new grants.
-- This is the booking policy snapshot at decision time, not ongoing assurance.
CREATE FUNCTION agenda_contract_coverage(t uuid,u uuid,student uuid,session uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT can_unit(t,u,'read') AND EXISTS(
 SELECT 1 FROM agenda_session s
 JOIN agenda_class a ON (a.tenant_id,a.unit_id,a.id)=(s.tenant_id,s.unit_id,s.class_id)
 JOIN agenda_modality m ON (m.tenant_id,m.unit_id,m.id)=(a.tenant_id,a.unit_id,a.modality_id)
 JOIN unit z ON (z.tenant_id,z.id)=(s.tenant_id,s.unit_id)
 JOIN enrollment e ON (e.tenant_id,e.unit_id,e.student_id)=(s.tenant_id,s.unit_id,student)
 JOIN enrollment_contract_term ct ON (ct.tenant_id,ct.unit_id,ct.enrollment_id)=(e.tenant_id,e.unit_id,e.id)
 JOIN student_unit su ON (su.tenant_id,su.unit_id,su.student_id)=(e.tenant_id,e.unit_id,e.student_id)
 JOIN student st ON (st.tenant_id,st.id)=(su.tenant_id,su.student_id)
 WHERE s.tenant_id=t AND s.unit_id=u AND s.id=session AND s.status='scheduled' AND s.starts_at>now()
 AND st.status='registered' AND e.status='active'
 AND ((s.starts_at AT TIME ZONE z.timezone)::date=((s.ends_at-interval '1 millisecond') AT TIME ZONE z.timezone)::date)
 AND (ct.document#>'{policy,modalities}') ? m.name
 AND e.starts_on<=(s.starts_at AT TIME ZONE z.timezone)::date
 AND (e.ends_on IS NULL OR e.ends_on>=((s.ends_at-interval '1 millisecond') AT TIME ZONE z.timezone)::date)
 AND policy_schedule_allowed(e.tenant_id,e.unit_id,e.id,s.starts_at)
 AND policy_schedule_allowed(e.tenant_id,e.unit_id,e.id,s.ends_at-interval '1 millisecond')
 AND EXISTS(SELECT 1 FROM contract c JOIN contract_term_acceptance r ON (r.tenant_id,r.unit_id,r.enrollment_id)=(c.tenant_id,c.unit_id,c.enrollment_id)
 WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed' AND r.document_hash=ct.document_hash)
 AND EXISTS(SELECT 1 FROM entitlement x WHERE x.tenant_id=e.tenant_id AND x.unit_id=e.unit_id AND x.enrollment_id=e.id
 AND x.status='active' AND x.valid_from<=s.starts_at AND x.valid_until>=s.ends_at))
 $$;
REVOKE ALL ON FUNCTION agenda_contract_coverage(uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION agenda_contract_coverage(uuid,uuid,uuid,uuid) TO athlyon_app;

-- Reused by insertion and FIFO waitlist promotion under 0011 transaction lock.
-- Once booked, a later contract change does not mutate historical reservations.
CREATE OR REPLACE FUNCTION agenda_student_available(t uuid,u uuid,student uuid,session uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 SELECT EXISTS(SELECT 1 FROM student s JOIN student_unit su ON su.tenant_id=s.tenant_id AND su.student_id=s.id
 WHERE s.tenant_id=t AND su.unit_id=u AND s.id=student AND s.status='registered')
 AND EXISTS(SELECT 1 FROM agenda_session b WHERE b.tenant_id=t AND b.unit_id=u AND b.id=session
 AND (NOT b.coverage_required OR agenda_contract_coverage(t,u,student,session)))
 AND NOT EXISTS(SELECT 1 FROM agenda_reservation r JOIN agenda_session a ON (a.tenant_id,a.unit_id,a.id)=(r.tenant_id,r.unit_id,r.session_id)
 JOIN agenda_session b ON (b.tenant_id,b.unit_id,b.id)=(t,u,session)
 WHERE r.tenant_id=t AND r.unit_id=u AND r.student_id=student AND r.state='booked' AND r.session_id<>session
 AND a.status='scheduled' AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at)
 $$;

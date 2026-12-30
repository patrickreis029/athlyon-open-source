-- Local, explicit package allowance. No payments, physical entry or retroactive debit.
SET search_path=athlyon,pg_catalog;
ALTER TABLE agenda_class ADD COLUMN credit_required boolean NOT NULL DEFAULT false CHECK(NOT credit_required OR coverage_required);
ALTER TABLE agenda_session ADD COLUMN credit_required boolean NOT NULL DEFAULT false CHECK(NOT credit_required OR coverage_required);
GRANT INSERT(credit_required) ON agenda_class TO athlyon_app;
CREATE OR REPLACE FUNCTION agenda_session_coverage_snapshot() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN SELECT coverage_required,credit_required INTO STRICT NEW.coverage_required,NEW.credit_required FROM agenda_class WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.class_id; RETURN NEW; END $$;
ALTER TABLE agenda_reservation ADD UNIQUE(tenant_id,unit_id,id);
CREATE TABLE agenda_credit_allowance(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),enrollment_id uuid NOT NULL,entitlement_id uuid NOT NULL,
 units integer NOT NULL CHECK(units BETWEEN 1 AND 1000),valid_from timestamptz NOT NULL,valid_until timestamptz NOT NULL,
 document_hash text NOT NULL CHECK(document_hash ~ '^[a-f0-9]{64}$'),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,enrollment_id),
 FOREIGN KEY(tenant_id,unit_id,enrollment_id,entitlement_id) REFERENCES entitlement(tenant_id,unit_id,enrollment_id,id));
CREATE TABLE agenda_credit_movement(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),allowance_id uuid NOT NULL,reservation_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('debit','return')),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,reservation_id,kind),
 FOREIGN KEY(tenant_id,unit_id,allowance_id) REFERENCES agenda_credit_allowance(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,reservation_id) REFERENCES agenda_reservation(tenant_id,unit_id,id));
CREATE INDEX agenda_credit_allowance_movements ON agenda_credit_movement(tenant_id,unit_id,allowance_id);
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['agenda_credit_allowance','agenda_credit_movement'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY credits_read ON %I FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,''read''))',tab);
 EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',tab);
 EXECUTE format('GRANT SELECT ON %I TO athlyon_app',tab);
 EXECUTE format('CREATE TRIGGER credit_audit AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION audit_write()',tab);
 END LOOP;
END $$;
CREATE POLICY allowance_insert ON agenda_credit_allowance FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY credit_movement_insert ON agenda_credit_movement FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'enrollment.write'));
GRANT INSERT(tenant_id,unit_id,enrollment_id,entitlement_id,units) ON agenda_credit_allowance TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,allowance_id,reservation_id,kind) ON agenda_credit_movement TO athlyon_app;

CREATE FUNCTION agenda_credit_grant_validate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 PERFORM agenda_lock(NEW.tenant_id,NEW.unit_id);
 SELECT x.valid_from,x.valid_until,ct.document_hash INTO STRICT NEW.valid_from,NEW.valid_until,NEW.document_hash
 FROM enrollment e JOIN entitlement x ON (x.tenant_id,x.unit_id,x.enrollment_id)=(e.tenant_id,e.unit_id,e.id)
 JOIN enrollment_contract_term ct ON (ct.tenant_id,ct.unit_id,ct.enrollment_id)=(e.tenant_id,e.unit_id,e.id)
 JOIN student st ON (st.tenant_id,st.id)=(e.tenant_id,e.student_id) JOIN student_unit su ON (su.tenant_id,su.unit_id,su.student_id)=(e.tenant_id,e.unit_id,e.student_id)
 WHERE st.status='registered' AND e.tenant_id=NEW.tenant_id AND e.unit_id=NEW.unit_id AND e.id=NEW.enrollment_id AND e.status='active' AND e.contract_type_snapshot='package'
 AND x.id=NEW.entitlement_id AND x.status='active' AND x.valid_from<=now() AND x.valid_until>now()
 AND EXISTS(SELECT 1 FROM contract c JOIN contract_term_acceptance r ON (r.tenant_id,r.unit_id,r.enrollment_id)=(c.tenant_id,c.unit_id,c.enrollment_id)
 WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed' AND r.document_hash=ct.document_hash);
 RETURN NEW;
EXCEPTION WHEN NO_DATA_FOUND THEN RAISE EXCEPTION 'Eligible accepted package required' USING ERRCODE='23514';
END $$;
CREATE TRIGGER agenda_credit_grant_guard BEFORE INSERT ON agenda_credit_allowance FOR EACH ROW EXECUTE FUNCTION agenda_credit_grant_validate();

-- Specific allowance's contract/entitlement must itself cover the whole session.
-- Active entitlement's paid invoice is a 0001/0003 invariant, not a new reception grant.
CREATE FUNCTION agenda_credit_candidate(t uuid,u uuid,student uuid,session uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 SELECT a.id FROM agenda_credit_allowance a
 JOIN enrollment e ON (e.tenant_id,e.unit_id,e.id)=(a.tenant_id,a.unit_id,a.enrollment_id)
 JOIN entitlement x ON (x.tenant_id,x.unit_id,x.enrollment_id,x.id)=(a.tenant_id,a.unit_id,a.enrollment_id,a.entitlement_id)
 JOIN enrollment_contract_term ct ON (ct.tenant_id,ct.unit_id,ct.enrollment_id)=(e.tenant_id,e.unit_id,e.id)
 JOIN agenda_session s ON (s.tenant_id,s.unit_id,s.id)=(a.tenant_id,a.unit_id,session)
 JOIN agenda_class cls ON (cls.tenant_id,cls.unit_id,cls.id)=(s.tenant_id,s.unit_id,s.class_id)
 JOIN agenda_modality m ON (m.tenant_id,m.unit_id,m.id)=(cls.tenant_id,cls.unit_id,cls.modality_id)
 JOIN unit z ON (z.tenant_id,z.id)=(s.tenant_id,s.unit_id)
 WHERE can_unit(t,u,'read') AND a.tenant_id=t AND a.unit_id=u AND e.student_id=student AND e.status='active'
 AND e.contract_type_snapshot='package' AND x.status='active' AND ct.document_hash=a.document_hash
 AND s.status='scheduled' AND s.starts_at>now() AND s.credit_required
 AND a.valid_from<=s.starts_at AND a.valid_until>=s.ends_at AND x.valid_from<=s.starts_at AND x.valid_until>=s.ends_at
 AND (ct.document#>'{policy,modalities}') ? m.name
 AND ((s.starts_at AT TIME ZONE z.timezone)::date=((s.ends_at-interval '1 millisecond') AT TIME ZONE z.timezone)::date)
 AND e.starts_on<=(s.starts_at AT TIME ZONE z.timezone)::date AND (e.ends_on IS NULL OR e.ends_on>=((s.ends_at-interval '1 millisecond') AT TIME ZONE z.timezone)::date)
 AND policy_schedule_allowed(t,u,e.id,s.starts_at) AND policy_schedule_allowed(t,u,e.id,s.ends_at-interval '1 millisecond')
 AND EXISTS(SELECT 1 FROM contract c JOIN contract_term_acceptance r ON (r.tenant_id,r.unit_id,r.enrollment_id)=(c.tenant_id,c.unit_id,c.enrollment_id)
 WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed' AND r.document_hash=ct.document_hash)
 AND a.units>coalesce((SELECT sum(CASE WHEN l.kind='debit' THEN 1 ELSE -1 END) FROM agenda_credit_movement l
 WHERE l.tenant_id=a.tenant_id AND l.unit_id=a.unit_id AND l.allowance_id=a.id),0)
 ORDER BY a.valid_until,a.id LIMIT 1
 $$;
CREATE OR REPLACE FUNCTION agenda_student_available(t uuid,u uuid,student uuid,session uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 SELECT EXISTS(SELECT 1 FROM student s JOIN student_unit su ON su.tenant_id=s.tenant_id AND su.student_id=s.id
 WHERE s.tenant_id=t AND su.unit_id=u AND s.id=student AND s.status='registered')
 AND EXISTS(SELECT 1 FROM agenda_session b WHERE b.tenant_id=t AND b.unit_id=u AND b.id=session
 AND (NOT b.coverage_required OR agenda_contract_coverage(t,u,student,session))
 AND (NOT b.credit_required OR agenda_credit_candidate(t,u,student,session) IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM agenda_reservation r JOIN agenda_session a ON (a.tenant_id,a.unit_id,a.id)=(r.tenant_id,r.unit_id,r.session_id)
 JOIN agenda_session b ON (b.tenant_id,b.unit_id,b.id)=(t,u,session)
 WHERE r.tenant_id=t AND r.unit_id=u AND r.student_id=student AND r.state='booked' AND r.session_id<>session
 AND a.status='scheduled' AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at)
 $$;
CREATE FUNCTION agenda_credit_movement_validate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE r record;
BEGIN
 PERFORM agenda_lock(NEW.tenant_id,NEW.unit_id);
 SELECT ar.*,s.credit_required INTO STRICT r FROM agenda_reservation ar JOIN agenda_session s ON (s.tenant_id,s.unit_id,s.id)=(ar.tenant_id,ar.unit_id,ar.session_id)
 WHERE ar.tenant_id=NEW.tenant_id AND ar.unit_id=NEW.unit_id AND ar.id=NEW.reservation_id;
 IF NOT r.credit_required THEN RAISE EXCEPTION 'Session does not use credits' USING ERRCODE='23514'; END IF;
 IF NEW.kind='debit' THEN
 IF r.state<>'booked' OR agenda_credit_candidate(NEW.tenant_id,NEW.unit_id,r.student_id,r.session_id) IS DISTINCT FROM NEW.allowance_id THEN RAISE EXCEPTION 'Available package required' USING ERRCODE='23514'; END IF;
 ELSE
 IF r.state<>'cancelled' OR NOT EXISTS(SELECT 1 FROM agenda_credit_movement d WHERE d.tenant_id=NEW.tenant_id AND d.unit_id=NEW.unit_id AND d.reservation_id=NEW.reservation_id AND d.allowance_id=NEW.allowance_id AND d.kind='debit') THEN RAISE EXCEPTION 'Prior debit and cancelled reservation required' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER agenda_credit_movement_guard BEFORE INSERT ON agenda_credit_movement FOR EACH ROW EXECUTE FUNCTION agenda_credit_movement_validate();
CREATE FUNCTION agenda_credit_settle() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE allowance uuid; required boolean;
BEGIN
 SELECT credit_required INTO STRICT required FROM agenda_session WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.session_id;
 IF NOT required THEN RETURN NEW; END IF;
 IF NEW.state='booked' AND (TG_OP='INSERT' OR OLD.state='waiting') THEN
 allowance:=agenda_credit_candidate(NEW.tenant_id,NEW.unit_id,NEW.student_id,NEW.session_id);
 IF allowance IS NULL THEN RAISE EXCEPTION 'Package unavailable for booking' USING ERRCODE='23514'; END IF;
 INSERT INTO agenda_credit_movement(tenant_id,unit_id,allowance_id,reservation_id,kind) VALUES(NEW.tenant_id,NEW.unit_id,allowance,NEW.id,'debit');
 ELSIF TG_OP='UPDATE' AND OLD.state='booked' AND NEW.state='cancelled' THEN
 SELECT allowance_id INTO STRICT allowance FROM agenda_credit_movement WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND reservation_id=NEW.id AND kind='debit';
 INSERT INTO agenda_credit_movement(tenant_id,unit_id,allowance_id,reservation_id,kind) VALUES(NEW.tenant_id,NEW.unit_id,allowance,NEW.id,'return');
 END IF;RETURN NEW;
END $$;
-- Alphabetical AFTER trigger order: return is recorded before 0011 agenda_promote_waitlist.
CREATE TRIGGER agenda_credit_settle_before_promotion AFTER INSERT OR UPDATE ON agenda_reservation FOR EACH ROW EXECUTE FUNCTION agenda_credit_settle();
REVOKE ALL ON FUNCTION agenda_credit_grant_validate(),agenda_credit_movement_validate(),agenda_credit_settle(),agenda_credit_candidate(uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION agenda_credit_candidate(uuid,uuid,uuid,uuid) TO athlyon_app;

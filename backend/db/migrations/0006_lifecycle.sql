-- Administrative lifecycle, local-only. Preserve original contracts, payment
-- rows, entitlement periods and audit history; no physical deletion.
SET search_path=athlyon,pg_catalog;
ALTER TABLE student ADD COLUMN access_blocked boolean NOT NULL DEFAULT false;
UPDATE student SET access_blocked=true WHERE status='inactive';
ALTER TABLE student ADD CONSTRAINT inactive_student_blocked CHECK(status<>'inactive' OR access_blocked);
ALTER TABLE entitlement DROP CONSTRAINT entitlement_status_check;
ALTER TABLE entitlement ADD CONSTRAINT entitlement_status_check CHECK(status IN('pending','active','suspended','revoked'));
-- Blocking, archive and student reference editing are owner-only;
-- ordinary student.write can still edit name.
CREATE FUNCTION validate_student_admin_fields() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 BEGIN
 IF (NEW.access_blocked IS DISTINCT FROM OLD.access_blocked OR NEW.member_ref IS DISTINCT FROM OLD.member_ref OR NEW.status IS DISTINCT FROM OLD.status)
 AND NOT can_unit(OLD.tenant_id,OLD.home_unit_id,'identity.link') THEN
 RAISE EXCEPTION 'Owner required for administrative student fields' USING ERRCODE='42501'; END IF;
 IF OLD.status='inactive' AND NEW.status<>'inactive' THEN RAISE EXCEPTION 'Archived student is terminal' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION validate_student_admin_fields() FROM PUBLIC;
CREATE TRIGGER student_admin_fields BEFORE UPDATE ON student FOR EACH ROW EXECUTE FUNCTION validate_student_admin_fields();
GRANT UPDATE(access_blocked,member_ref) ON student TO athlyon_app;

CREATE POLICY enrollment_owner_lifecycle ON enrollment FOR UPDATE TO athlyon_app
 USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY entitlement_owner_lifecycle ON entitlement FOR UPDATE TO athlyon_app
 USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY payment_event_owner_read ON payment_event FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
GRANT UPDATE(status) ON enrollment,entitlement TO athlyon_app;

CREATE FUNCTION validate_admin_enrollment_transition() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 BEGIN
 IF current_user='athlyon_app' AND OLD.status<>'pending_contract' AND NEW.ends_on IS DISTINCT FROM OLD.ends_on THEN RAISE EXCEPTION 'Contract validity is immutable after acceptance' USING ERRCODE='23514'; END IF;
 IF NEW.status=OLD.status THEN RETURN NEW; END IF;
 IF current_user='athlyon_app' THEN
 IF NOT can_unit(OLD.tenant_id,OLD.unit_id,'identity.link') OR NOT (
   (OLD.status='active' AND NEW.status='frozen') OR
   (OLD.status='frozen' AND NEW.status='active') OR
   (OLD.status NOT IN('cancelled','expired') AND NEW.status='cancelled')
 ) THEN RAISE EXCEPTION 'Administrative transition not permitted' USING ERRCODE='23514'; END IF;
 IF NEW.status='active' AND NOT EXISTS(
 SELECT 1 FROM student s JOIN entitlement x ON x.tenant_id=NEW.tenant_id AND x.unit_id=NEW.unit_id AND x.enrollment_id=NEW.id
 WHERE s.tenant_id=NEW.tenant_id AND s.id=NEW.student_id AND s.status='registered' AND NOT s.access_blocked
 AND x.status='suspended' AND x.valid_from<=now() AND now()<x.valid_until
 ) THEN RAISE EXCEPTION 'Reactivation requires eligible student and original unexpired entitlement' USING ERRCODE='23514'; END IF;
 ELSIF current_user='athlyon_domain' AND OLD.status='frozen' THEN
 RAISE EXCEPTION 'Frozen enrollment requires explicit owner reactivation' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION validate_admin_enrollment_transition() FROM PUBLIC;
CREATE TRIGGER enrollment_admin_validate BEFORE UPDATE ON enrollment FOR EACH ROW EXECUTE FUNCTION validate_admin_enrollment_transition();

CREATE FUNCTION validate_admin_entitlement_transition() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 BEGIN
 IF OLD.status IN('active','suspended','revoked') AND
 (NEW.valid_from IS DISTINCT FROM OLD.valid_from OR NEW.valid_until IS DISTINCT FROM OLD.valid_until)
 THEN RAISE EXCEPTION 'Original confirmed entitlement period is immutable' USING ERRCODE='23514'; END IF;
 IF NEW.status=OLD.status THEN RETURN NEW; END IF;
 IF current_user='athlyon_app' THEN
 IF NOT can_unit(OLD.tenant_id,OLD.unit_id,'identity.link') OR NOT (
 (OLD.status='active' AND NEW.status='suspended') OR (OLD.status='suspended' AND NEW.status='active')
 OR (NEW.status='revoked' AND EXISTS(SELECT 1 FROM enrollment e WHERE e.tenant_id=NEW.tenant_id AND e.unit_id=NEW.unit_id AND e.id=NEW.enrollment_id AND e.status='cancelled'))) THEN RAISE EXCEPTION 'Administrative entitlement transition not permitted' USING ERRCODE='23514'; END IF;
 ELSIF current_user='athlyon_domain' AND OLD.status='suspended' AND NEW.status<>'revoked' THEN
 RAISE EXCEPTION 'Suspended entitlement requires explicit owner reactivation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION validate_admin_entitlement_transition() FROM PUBLIC;
CREATE TRIGGER entitlement_admin_validate BEFORE UPDATE ON entitlement FOR EACH ROW EXECUTE FUNCTION validate_admin_entitlement_transition();

CREATE FUNCTION lifecycle_consistency() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 DECLARE eid uuid; t uuid; u uuid;
 BEGIN
 t:=NEW.tenant_id; u:=NEW.unit_id;
 IF TG_TABLE_NAME='enrollment' THEN eid:=NEW.id; ELSE eid:=NEW.enrollment_id; END IF;
 IF EXISTS(SELECT 1 FROM enrollment e JOIN entitlement x ON (x.tenant_id,x.unit_id,x.enrollment_id)=(e.tenant_id,e.unit_id,e.id)
 WHERE e.tenant_id=t AND e.unit_id=u AND e.id=eid AND (
 (e.status='cancelled' AND x.status<>'revoked')
 OR (e.status='frozen' AND x.status='active') OR (e.status='active' AND x.status='suspended')
 OR (x.status='suspended' AND e.status<>'frozen')
 )) THEN RAISE EXCEPTION 'Commit refused: inconsistent administrative lifecycle' USING ERRCODE='23514'; END IF;
 RETURN NULL;
 END $$;
REVOKE ALL ON FUNCTION lifecycle_consistency() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER enrollment_lifecycle_consistency AFTER UPDATE ON enrollment
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION lifecycle_consistency();
CREATE CONSTRAINT TRIGGER entitlement_lifecycle_consistency AFTER INSERT OR UPDATE ON entitlement
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION lifecycle_consistency();

-- Owner-only transactional command; no period changes, no payment changes.
CREATE FUNCTION manage_enrollment(p_tenant uuid,p_unit uuid,p_id uuid,p_version integer,p_action text)
 RETURNS enrollment LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE current enrollment; target text;
 BEGIN
 IF NOT can_unit(p_tenant,p_unit,'identity.link') THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT current FROM enrollment WHERE tenant_id=p_tenant AND unit_id=p_unit AND id=p_id AND version=p_version FOR UPDATE;
 target:=CASE p_action WHEN 'freeze' THEN 'frozen' WHEN 'reactivate' THEN 'active' WHEN 'cancel' THEN 'cancelled' ELSE NULL END;
 IF target IS NULL OR current.status=target THEN RAISE EXCEPTION 'Invalid lifecycle action' USING ERRCODE='23514'; END IF;
 UPDATE enrollment SET status=target WHERE tenant_id=p_tenant AND unit_id=p_unit AND id=p_id RETURNING * INTO current;
 IF p_action='freeze' THEN
 UPDATE entitlement SET status='suspended' WHERE tenant_id=p_tenant AND unit_id=p_unit AND enrollment_id=p_id AND status='active';
 ELSIF p_action='reactivate' THEN
 UPDATE entitlement SET status='active' WHERE tenant_id=p_tenant AND unit_id=p_unit AND enrollment_id=p_id AND status='suspended';
 ELSE
 UPDATE entitlement SET status='revoked' WHERE tenant_id=p_tenant AND unit_id=p_unit AND enrollment_id=p_id AND status<>'revoked';
 END IF;
 RETURN current;
 END $$;
REVOKE ALL ON FUNCTION manage_enrollment(uuid,uuid,uuid,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION manage_enrollment(uuid,uuid,uuid,integer,text) TO athlyon_app;

CREATE FUNCTION effective_access(p_tenant uuid,p_unit uuid,p_entitlement uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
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
 AND EXISTS(SELECT 1 FROM contract c WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed'))
 $$;
REVOKE ALL ON FUNCTION effective_access(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION effective_access(uuid,uuid,uuid) TO athlyon_app,athlyon_domain;

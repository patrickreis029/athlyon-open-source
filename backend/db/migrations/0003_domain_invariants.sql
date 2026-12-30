SET search_path = athlyon, pg_catalog;

-- The database owns versions and timestamps; callers provide If-Match filters.
CREATE FUNCTION bump_row_version() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path = pg_catalog, athlyon AS $$
BEGIN
 NEW.version := OLD.version + 1;
 NEW.updated_at := clock_timestamp();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION bump_row_version() FROM PUBLIC;

-- Capture commercial terms at enrollment; ordinary runtime may not modify
-- this snapshot. No plan history service is claimed in this foundation.
CREATE FUNCTION snapshot_plan() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path = pg_catalog, athlyon AS $$
DECLARE p record; s_status text;
BEGIN
 SELECT version,amount_minor,status,period INTO p
 FROM plan WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.plan_id;
 IF NOT FOUND OR p.status<>'active' OR p.version<>NEW.plan_version THEN
   RAISE EXCEPTION 'Plan is unavailable or version differs' USING ERRCODE='23514';
 END IF;
 SELECT status INTO s_status FROM student WHERE tenant_id=NEW.tenant_id AND id=NEW.student_id;
 IF NOT FOUND OR s_status<>'registered' THEN RAISE EXCEPTION 'Student unavailable' USING ERRCODE='23514'; END IF;
 NEW.amount_minor_snapshot := p.amount_minor;
 NEW.period_snapshot := p.period;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION snapshot_plan() FROM PUBLIC;
CREATE TRIGGER enrollment_snapshot BEFORE INSERT ON enrollment FOR EACH ROW EXECUTE FUNCTION snapshot_plan();

CREATE FUNCTION validate_initial_invoice() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path = pg_catalog, athlyon AS $$
DECLARE e record;
BEGIN
 SELECT status,amount_minor_snapshot INTO e FROM enrollment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.enrollment_id;
 IF NOT FOUND OR e.status<>'pending_payment' OR NEW.cycle_key<>'initial' OR NEW.amount_minor<>e.amount_minor_snapshot OR
 NOT EXISTS (SELECT 1 FROM contract c WHERE c.tenant_id=NEW.tenant_id AND c.unit_id=NEW.unit_id AND c.enrollment_id=NEW.enrollment_id AND c.status='signed')
 THEN RAISE EXCEPTION 'Signed contract, pending payment and correct enrollment amount required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_initial_invoice() FROM PUBLIC;
CREATE TRIGGER invoice_initial_validate BEFORE INSERT ON invoice FOR EACH ROW EXECUTE FUNCTION validate_initial_invoice();

-- These events and domain role exist only to validate a synthetic payment
-- lifecycle. No provider identity/receipt/signature is verified in this DB.
CREATE FUNCTION validate_payment_event_amount() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path = pg_catalog, athlyon AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM invoice i WHERE i.tenant_id=NEW.tenant_id AND i.unit_id=NEW.unit_id AND i.id=NEW.invoice_id AND i.amount_minor=NEW.amount_minor)
 THEN RAISE EXCEPTION 'Synthetic event amount must match invoice' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_payment_event_amount() FROM PUBLIC;
CREATE TRIGGER payment_event_amount BEFORE INSERT ON payment_event FOR EACH ROW EXECUTE FUNCTION validate_payment_event_amount();

CREATE FUNCTION validate_domain_invoice_state() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path = pg_catalog, athlyon AS $$
DECLARE has_confirmed boolean; has_refund boolean;
BEGIN
 IF NEW.status=OLD.status THEN RETURN NEW; END IF;
 IF OLD.status IN ('cancelled','refunded') THEN RAISE EXCEPTION 'Terminal invoice status' USING ERRCODE='23514'; END IF;
 SELECT coalesce(bool_or(type='confirmed'),false),coalesce(bool_or(type='refund'),false)
 INTO has_confirmed,has_refund FROM payment_event
 WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND invoice_id=NEW.id;
 IF NEW.status='paid' AND (NOT has_confirmed OR has_refund) THEN
   RAISE EXCEPTION 'Confirmed unrefunded fixture event required' USING ERRCODE='23514';
 END IF;
 IF NEW.status='refunded' AND (NOT has_confirmed OR NOT has_refund) THEN
   RAISE EXCEPTION 'Confirmed and refund fixture events required' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_domain_invoice_state() FROM PUBLIC;
CREATE TRIGGER invoice_status_validate BEFORE UPDATE OF status ON invoice FOR EACH ROW EXECUTE FUNCTION validate_domain_invoice_state();

CREATE FUNCTION validate_enrollment_state() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path = pg_catalog, athlyon AS $$
BEGIN
 IF NEW.status=OLD.status THEN RETURN NEW; END IF;
 IF OLD.status IN ('cancelled','expired') THEN RAISE EXCEPTION 'Terminal enrollment status' USING ERRCODE='23514'; END IF;
 IF NEW.status IN ('pending_payment','active') AND NOT EXISTS (
   SELECT 1 FROM contract c WHERE c.tenant_id=NEW.tenant_id AND c.unit_id=NEW.unit_id AND c.enrollment_id=NEW.id AND c.status='signed'
 ) THEN RAISE EXCEPTION 'Signed contract required' USING ERRCODE='23514'; END IF;
 IF NEW.status='active' AND NOT EXISTS (
   SELECT 1 FROM invoice i WHERE i.tenant_id=NEW.tenant_id AND i.unit_id=NEW.unit_id AND i.enrollment_id=NEW.id AND i.status='paid'
 ) THEN RAISE EXCEPTION 'Paid invoice required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_enrollment_state() FROM PUBLIC;
CREATE TRIGGER enrollment_status_validate BEFORE UPDATE OF status ON enrollment FOR EACH ROW EXECUTE FUNCTION validate_enrollment_state();

CREATE FUNCTION validate_entitlement_state() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path = pg_catalog, athlyon AS $$
DECLARE term text; confirmed_at timestamptz; duration interval;
BEGIN
 IF TG_OP='UPDATE' AND OLD.status='revoked' AND NEW.status<>'revoked' THEN
   RAISE EXCEPTION 'Revoked entitlement is terminal' USING ERRCODE='23514';
 END IF;
 IF NEW.status='active' AND NOT EXISTS (
 SELECT 1 FROM invoice i JOIN enrollment e ON e.tenant_id=i.tenant_id AND e.unit_id=i.unit_id AND e.id=i.enrollment_id
 WHERE i.tenant_id=NEW.tenant_id AND i.unit_id=NEW.unit_id AND i.id=NEW.invoice_id AND e.id=NEW.enrollment_id
 AND i.status='paid' AND e.status='active' AND EXISTS (
 SELECT 1 FROM contract c WHERE c.tenant_id=e.tenant_id AND c.unit_id=e.unit_id AND c.enrollment_id=e.id AND c.status='signed'
 )) THEN RAISE EXCEPTION 'Active enrollment and signed contract with paid invoice required' USING ERRCODE='23514'; END IF;
 IF NEW.status='active' AND (TG_OP='INSERT' OR OLD.status<>'active') THEN
   SELECT period_snapshot INTO term FROM enrollment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.enrollment_id;
   duration := CASE term WHEN 'daily' THEN interval '1 day' WHEN 'monthly' THEN interval '1 month'
     WHEN 'quarterly' THEN interval '3 months' WHEN 'semiannual' THEN interval '6 months' WHEN 'annual' THEN interval '1 year' ELSE NULL END;
   SELECT min(received_at) INTO confirmed_at FROM payment_event WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND invoice_id=NEW.invoice_id AND type='confirmed';
   IF confirmed_at IS NULL OR duration IS NULL OR NEW.valid_from<confirmed_at OR NEW.valid_until<>NEW.valid_from+duration THEN
     RAISE EXCEPTION 'Active dated entitlement requires full period after confirmation' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_entitlement_state() FROM PUBLIC;
CREATE TRIGGER entitlement_state_validate BEFORE INSERT OR UPDATE ON entitlement FOR EACH ROW EXECUTE FUNCTION validate_entitlement_state();

CREATE TRIGGER student_version BEFORE UPDATE ON student FOR EACH ROW EXECUTE FUNCTION bump_row_version();
CREATE TRIGGER plan_version BEFORE UPDATE ON plan FOR EACH ROW EXECUTE FUNCTION bump_row_version();
CREATE TRIGGER enrollment_version BEFORE UPDATE ON enrollment FOR EACH ROW EXECUTE FUNCTION bump_row_version();
CREATE TRIGGER contract_version BEFORE UPDATE ON contract FOR EACH ROW EXECUTE FUNCTION bump_row_version();
CREATE TRIGGER invoice_version BEFORE UPDATE ON invoice FOR EACH ROW EXECUTE FUNCTION bump_row_version();
CREATE TRIGGER entitlement_version BEFORE UPDATE ON entitlement FOR EACH ROW EXECUTE FUNCTION bump_row_version();
CREATE TRIGGER payment_version BEFORE UPDATE ON payment FOR EACH ROW EXECUTE FUNCTION bump_row_version();

-- Prevent partially updated business state from ever committing. This is a
-- local database invariant, not a replacement for external PSP verification.
CREATE FUNCTION validate_aggregate_state_deferred() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path = pg_catalog, athlyon AS $$
DECLARE t uuid; u uuid; e_id uuid; i_id uuid;
BEGIN
 IF TG_OP='DELETE' THEN
   t:=OLD.tenant_id; u:=OLD.unit_id;
   IF TG_TABLE_NAME='enrollment' THEN e_id:=OLD.id;
   ELSIF TG_TABLE_NAME IN ('payment','payment_event') THEN i_id:=OLD.invoice_id;
   ELSE e_id:=OLD.enrollment_id; END IF;
 ELSE
   t:=NEW.tenant_id; u:=NEW.unit_id;
   IF TG_TABLE_NAME='enrollment' THEN e_id:=NEW.id;
   ELSIF TG_TABLE_NAME IN ('payment','payment_event') THEN i_id:=NEW.invoice_id;
   ELSE e_id:=NEW.enrollment_id; END IF;
 END IF;
 IF i_id IS NOT NULL THEN SELECT enrollment_id INTO e_id FROM invoice WHERE tenant_id=t AND unit_id=u AND id=i_id; END IF;
 IF e_id IS NULL THEN RETURN NULL; END IF;
 IF EXISTS (SELECT 1 FROM enrollment e WHERE e.tenant_id=t AND e.unit_id=u AND e.id=e_id AND e.status='active'
   AND (NOT EXISTS(SELECT 1 FROM contract c WHERE c.tenant_id=t AND c.unit_id=u AND c.enrollment_id=e_id AND c.status='signed')
     OR NOT EXISTS(SELECT 1 FROM invoice i WHERE i.tenant_id=t AND i.unit_id=u AND i.enrollment_id=e_id AND i.status='paid')))
 THEN RAISE EXCEPTION 'Commit refused: active enrollment requires paid invoice and signed contract' USING ERRCODE='23514'; END IF;
 IF EXISTS (SELECT 1 FROM entitlement x JOIN enrollment e ON (e.tenant_id,e.unit_id,e.id)=(x.tenant_id,x.unit_id,x.enrollment_id)
   JOIN invoice i ON (i.tenant_id,i.unit_id,i.id)=(x.tenant_id,x.unit_id,x.invoice_id)
   WHERE x.tenant_id=t AND x.unit_id=u AND x.enrollment_id=e_id AND x.status='active'
   AND (e.status<>'active' OR i.status<>'paid' OR NOT EXISTS(SELECT 1 FROM contract c WHERE c.tenant_id=t AND c.unit_id=u AND c.enrollment_id=e_id AND c.status='signed')))
 THEN RAISE EXCEPTION 'Commit refused: inconsistent active entitlement' USING ERRCODE='23514'; END IF;
 IF EXISTS (SELECT 1 FROM invoice i WHERE i.tenant_id=t AND i.unit_id=u AND i.enrollment_id=e_id AND i.status='paid'
   AND EXISTS(SELECT 1 FROM payment_event pe WHERE pe.tenant_id=t AND pe.unit_id=u AND pe.invoice_id=i.id AND pe.type='refund'))
 THEN RAISE EXCEPTION 'Commit refused: paid invoice has refund event' USING ERRCODE='23514'; END IF;
 IF EXISTS (SELECT 1 FROM payment p JOIN invoice i ON (i.tenant_id,i.unit_id,i.id)=(p.tenant_id,p.unit_id,p.invoice_id)
   WHERE p.tenant_id=t AND p.unit_id=u AND i.enrollment_id=e_id
    AND ((p.status='confirmed' AND i.status<>'paid') OR (p.status='refunded' AND i.status<>'refunded')))
 THEN RAISE EXCEPTION 'Commit refused: payment state conflicts with invoice' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION validate_aggregate_state_deferred() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER enrollment_consistency AFTER UPDATE ON enrollment DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_aggregate_state_deferred();
CREATE CONSTRAINT TRIGGER contract_consistency AFTER UPDATE ON contract DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_aggregate_state_deferred();
CREATE CONSTRAINT TRIGGER invoice_consistency AFTER UPDATE ON invoice DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_aggregate_state_deferred();
CREATE CONSTRAINT TRIGGER entitlement_consistency AFTER INSERT OR UPDATE ON entitlement DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_aggregate_state_deferred();
CREATE CONSTRAINT TRIGGER payment_consistency AFTER INSERT OR UPDATE ON payment DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_aggregate_state_deferred();
CREATE CONSTRAINT TRIGGER payment_event_consistency AFTER INSERT ON payment_event DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_aggregate_state_deferred();

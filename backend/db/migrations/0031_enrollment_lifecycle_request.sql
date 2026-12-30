-- Explicit local requests, decisions and execution receipts. No automatic
-- billing, renewal, refund, fee collection, scheduled job or legal decision.
SET search_path=athlyon,pg_catalog;
CREATE TABLE enrollment_lifecycle_request(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 enrollment_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN('freeze','cancel')),
 effective_date date NOT NULL,ends_on date,
 reason_code text NOT NULL CHECK(reason_code IN('personal','health','relocation','financial','service','other')),
 enrollment_version integer NOT NULL CHECK(enrollment_version>0),
 preview jsonb NOT NULL CHECK(jsonb_typeof(preview)='object'),
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),
 status text NOT NULL DEFAULT 'pending_review' CHECK(status IN('pending_review','approved','declined','executed')),
 decision_reason text CHECK(decision_reason IN('policy_confirmed','manual_review','request_withdrawn','other')),
 decided_by uuid REFERENCES principal(id),decided_at timestamptz,
 executed_by uuid REFERENCES principal(id),executed_at timestamptz,execution_preview jsonb,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),FOREIGN KEY(tenant_id,unit_id,enrollment_id) REFERENCES enrollment(tenant_id,unit_id,id),
 CHECK((kind='freeze' AND ends_on IS NOT NULL AND ends_on>effective_date) OR(kind='cancel' AND ends_on IS NULL)),
 CHECK((status='pending_review')=(decided_at IS NULL AND decided_by IS NULL AND decision_reason IS NULL)),
 CHECK((status='executed')=(executed_at IS NOT NULL AND executed_by IS NOT NULL AND execution_preview IS NOT NULL))
);
CREATE UNIQUE INDEX lifecycle_one_active_request ON enrollment_lifecycle_request(tenant_id,unit_id,enrollment_id) WHERE status IN('pending_review','approved');
CREATE TABLE enrollment_lifecycle_history(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),request_id uuid NOT NULL,
 from_status text,to_status text NOT NULL,actor_id uuid NOT NULL REFERENCES principal(id),reason_code text,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),FOREIGN KEY(tenant_id,unit_id,request_id) REFERENCES enrollment_lifecycle_request(tenant_id,unit_id,id)
);
ALTER TABLE enrollment_lifecycle_request ENABLE ROW LEVEL SECURITY;ALTER TABLE enrollment_lifecycle_request FORCE ROW LEVEL SECURITY;
ALTER TABLE enrollment_lifecycle_history ENABLE ROW LEVEL SECURITY;ALTER TABLE enrollment_lifecycle_history FORCE ROW LEVEL SECURITY;
CREATE POLICY lifecycle_request_read ON enrollment_lifecycle_request FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY lifecycle_request_insert ON enrollment_lifecycle_request FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor() AND status='pending_review');
CREATE POLICY lifecycle_request_update ON enrollment_lifecycle_request FOR UPDATE TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY lifecycle_history_read ON enrollment_lifecycle_history FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE ROLE athlyon_lifecycle_history_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_lifecycle_history_writer;
GRANT EXECUTE ON FUNCTION ctx_tenant(),ctx_unit(),ctx_actor() TO athlyon_lifecycle_history_writer;
CREATE POLICY lifecycle_history_writer ON enrollment_lifecycle_history FOR INSERT TO athlyon_lifecycle_history_writer WITH CHECK(tenant_id=ctx_tenant() AND unit_id=ctx_unit() AND actor_id=ctx_actor());
REVOKE ALL ON enrollment_lifecycle_request,enrollment_lifecycle_history FROM PUBLIC;
GRANT SELECT ON enrollment_lifecycle_request,enrollment_lifecycle_history TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,enrollment_id,kind,effective_date,ends_on,reason_code,enrollment_version,preview) ON enrollment_lifecycle_request TO athlyon_app;
GRANT UPDATE(status,decision_reason,execution_preview) ON enrollment_lifecycle_request TO athlyon_app;
GRANT INSERT ON enrollment_lifecycle_history TO athlyon_lifecycle_history_writer;
CREATE FUNCTION lifecycle_request_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE e enrollment; today date;
BEGIN
 IF NOT can_unit(NEW.tenant_id,NEW.unit_id,'identity.link') THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 SELECT (now() AT TIME ZONE timezone)::date INTO STRICT today FROM unit WHERE tenant_id=NEW.tenant_id AND id=NEW.unit_id;
 SELECT * INTO STRICT e FROM enrollment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.enrollment_id;
 IF TG_OP='INSERT' THEN
  IF NEW.effective_date<today OR NEW.enrollment_version<>e.version OR NEW.preview->>'enrollmentId' IS DISTINCT FROM NEW.enrollment_id::text OR NEW.preview->>'kind' IS DISTINCT FROM NEW.kind OR NEW.preview->>'effectiveDate' IS DISTINCT FROM NEW.effective_date::text OR NEW.preview->'synthetic' IS DISTINCT FROM 'true'::jsonb THEN
   RAISE EXCEPTION 'Invalid lifecycle request preview' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status='pending_review' AND NEW.status IN('approved','declined') OR OLD.status='approved' AND NEW.status='declined' AND NEW.decision_reason='request_withdrawn' THEN
  IF NEW.decision_reason IS NULL OR NEW.execution_preview IS NOT NULL THEN RAISE EXCEPTION 'Decision reason required' USING ERRCODE='23514'; END IF;
  NEW.decided_by:=ctx_actor();NEW.decided_at:=clock_timestamp();
 ELSIF OLD.status='approved' AND NEW.status='executed' THEN
  IF NEW.decision_reason IS DISTINCT FROM OLD.decision_reason OR NEW.effective_date<>today OR e.version<>OLD.enrollment_version+1
     OR e.status<>(CASE NEW.kind WHEN 'freeze' THEN 'frozen' ELSE 'cancelled' END)
     OR NEW.execution_preview IS NULL OR NEW.execution_preview->'safeToExecute' IS DISTINCT FROM 'true'::jsonb
     OR NEW.execution_preview->>'enrollmentId' IS DISTINCT FROM NEW.enrollment_id::text
     OR NEW.execution_preview->>'kind' IS DISTINCT FROM NEW.kind
     OR NEW.execution_preview->>'effectiveDate' IS DISTINCT FROM NEW.effective_date::text
     OR NOT EXISTS(SELECT 1 FROM enrollment_contract_term d WHERE d.tenant_id=NEW.tenant_id AND d.unit_id=NEW.unit_id AND d.enrollment_id=NEW.enrollment_id)
     OR EXISTS(SELECT 1 FROM invoice i WHERE i.tenant_id=NEW.tenant_id AND i.unit_id=NEW.unit_id AND i.enrollment_id=NEW.enrollment_id AND i.status IN('open','overdue','partial'))
     OR EXISTS(SELECT 1 FROM billing_schedule b WHERE b.tenant_id=NEW.tenant_id AND b.unit_id=NEW.unit_id AND b.enrollment_id=NEW.enrollment_id AND b.status<>'cancelled')
  THEN RAISE EXCEPTION 'Execution must match local approved safe lifecycle state' USING ERRCODE='23514'; END IF;
  NEW.executed_by:=ctx_actor();NEW.executed_at:=clock_timestamp();
 ELSE RAISE EXCEPTION 'Lifecycle request transition unavailable' USING ERRCODE='23514'; END IF;
 NEW.updated_at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lifecycle_request_guard() FROM PUBLIC;
CREATE TRIGGER lifecycle_request_guard BEFORE INSERT OR UPDATE ON enrollment_lifecycle_request FOR EACH ROW EXECUTE FUNCTION lifecycle_request_guard();
CREATE FUNCTION capture_lifecycle_history() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 INSERT INTO enrollment_lifecycle_history(tenant_id,unit_id,request_id,from_status,to_status,actor_id,reason_code)
 VALUES(NEW.tenant_id,NEW.unit_id,NEW.id,CASE WHEN TG_OP='UPDATE' THEN OLD.status ELSE NULL END,NEW.status,ctx_actor(),CASE WHEN TG_OP='INSERT' THEN NEW.reason_code ELSE NEW.decision_reason END);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION capture_lifecycle_history() FROM PUBLIC;
ALTER FUNCTION capture_lifecycle_history() OWNER TO athlyon_lifecycle_history_writer;
CREATE TRIGGER lifecycle_history AFTER INSERT OR UPDATE ON enrollment_lifecycle_request FOR EACH ROW EXECUTE FUNCTION capture_lifecycle_history();
CREATE TRIGGER audit_lifecycle_request AFTER INSERT OR UPDATE ON enrollment_lifecycle_request FOR EACH ROW EXECUTE FUNCTION audit_write();

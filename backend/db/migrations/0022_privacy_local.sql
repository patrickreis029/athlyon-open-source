-- Titular requests: local synthetic administrative workflow only.
-- No personal documents, free-text identity records, real data processing,
-- data exports, automatic deletion or actual communication with a titular.
SET search_path=athlyon,pg_catalog;
CREATE TABLE privacy_request_local(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),
 subject_ref text NOT NULL CHECK(subject_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 right_kind text NOT NULL CHECK(right_kind IN('access','correction','export','blocking','deletion')),
 representation text NOT NULL CHECK(representation IN('self','representative')),
 target_days integer NOT NULL CHECK(target_days BETWEEN 0 AND 90),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 due_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'submitted' CHECK(status IN('submitted','verified','verification_failed','approved','partially_approved','denied','executed_simulated','closed')),
 identity_verified boolean,representative_verified boolean,
 decision text CHECK(decision IN('approved','partially_approved','denied')),
 retention text CHECK(retention IN('not_applicable','no_hold_identified','legal_hold','review_required')),
 reason_code text CHECK(reason_code IN('scope_confirmed','restricted_scope','legal_retention','verification_failed','no_record','requires_legal_review')),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 executed_at timestamptz,closed_at timestamptz,
 PRIMARY KEY(tenant_id,unit_id,id),FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 CHECK(status='closed' OR closed_at IS NULL),
 CHECK(executed_at IS NULL OR status IN('executed_simulated','closed'))
);
CREATE INDEX privacy_request_due ON privacy_request_local(tenant_id,unit_id,status,due_at);
CREATE TABLE privacy_history_local(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),request_id uuid NOT NULL,
 from_status text,to_status text NOT NULL,actor_id uuid NOT NULL REFERENCES principal(id),
 identity_verified boolean,representative_verified boolean,decision text,retention text,reason_code text,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),FOREIGN KEY(tenant_id,unit_id,request_id) REFERENCES privacy_request_local(tenant_id,unit_id,id)
);
ALTER TABLE privacy_request_local ENABLE ROW LEVEL SECURITY;ALTER TABLE privacy_request_local FORCE ROW LEVEL SECURITY;
ALTER TABLE privacy_history_local ENABLE ROW LEVEL SECURITY;ALTER TABLE privacy_history_local FORCE ROW LEVEL SECURITY;
CREATE POLICY privacy_read ON privacy_request_local FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY privacy_create ON privacy_request_local FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor() AND status='submitted');
CREATE POLICY privacy_update ON privacy_request_local FOR UPDATE TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY privacy_history_read ON privacy_history_local FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE ROLE athlyon_privacy_history_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_privacy_history_writer;
GRANT EXECUTE ON FUNCTION ctx_actor(),ctx_tenant(),ctx_unit() TO athlyon_privacy_history_writer;
CREATE POLICY privacy_history_writer ON privacy_history_local FOR INSERT TO athlyon_privacy_history_writer WITH CHECK(tenant_id=ctx_tenant() AND unit_id=ctx_unit() AND actor_id=ctx_actor());
REVOKE ALL ON privacy_request_local,privacy_history_local FROM PUBLIC;
GRANT SELECT ON privacy_request_local,privacy_history_local TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,subject_ref,right_kind,representation,target_days) ON privacy_request_local TO athlyon_app;
GRANT UPDATE(status,identity_verified,representative_verified,decision,retention,reason_code) ON privacy_request_local TO athlyon_app;
GRANT INSERT ON privacy_history_local TO athlyon_privacy_history_writer;
CREATE FUNCTION privacy_transition() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NOT can_unit(NEW.tenant_id,NEW.unit_id,'identity.link') THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE='42501'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'submitted' OR NEW.identity_verified IS NOT NULL OR NEW.representative_verified IS NOT NULL OR NEW.decision IS NOT NULL OR NEW.retention IS NOT NULL OR NEW.reason_code IS NOT NULL THEN
   RAISE EXCEPTION 'Invalid initial privacy state' USING ERRCODE='23514'; END IF;
  NEW.due_at:=NEW.created_at + NEW.target_days * interval '24 hours';
  RETURN NEW;
 END IF;
 IF OLD.status='submitted' AND NEW.status IN('verified','verification_failed') THEN
  IF NEW.identity_verified IS NULL OR NEW.representative_verified IS NULL OR NEW.decision IS NOT NULL OR NEW.retention IS NOT NULL OR NEW.reason_code IS NOT NULL OR
  (OLD.representation='self' AND NEW.representative_verified) OR
  ((NEW.status='verified')<>(NEW.identity_verified AND (OLD.representation='self' OR NEW.representative_verified))) THEN
   RAISE EXCEPTION 'Invalid verification' USING ERRCODE='23514'; END IF;
  IF NEW.status='verification_failed' THEN NEW.reason_code:='verification_failed'; END IF;
 ELSIF OLD.status='verified' AND NEW.status IN('approved','partially_approved','denied') THEN
  IF NEW.identity_verified IS DISTINCT FROM OLD.identity_verified OR NEW.representative_verified IS DISTINCT FROM OLD.representative_verified OR
  NEW.decision IS DISTINCT FROM NEW.status OR NEW.retention IS NULL OR NEW.reason_code IS NULL OR NEW.reason_code='verification_failed' OR
  (NEW.decision='approved' AND NEW.reason_code<>'scope_confirmed') OR
  (NEW.decision<>'approved' AND NEW.reason_code='scope_confirmed') OR
  (NEW.retention='review_required' AND NEW.decision<>'denied') OR
  (NEW.right_kind IN('blocking','deletion') AND NEW.retention='not_applicable') OR
  (NEW.right_kind IN('blocking','deletion') AND NEW.retention='legal_hold' AND NEW.decision='approved') OR
  (NEW.retention='legal_hold' AND NEW.reason_code<>'legal_retention') OR
  (NEW.retention='review_required' AND NEW.reason_code<>'requires_legal_review') THEN
  RAISE EXCEPTION 'Invalid review or retention decision' USING ERRCODE='23514'; END IF;
 ELSIF OLD.status IN('approved','partially_approved') AND NEW.status='executed_simulated' THEN
  IF (NEW.identity_verified,NEW.representative_verified,NEW.decision,NEW.retention,NEW.reason_code) IS DISTINCT FROM
     (OLD.identity_verified,OLD.representative_verified,OLD.decision,OLD.retention,OLD.reason_code) THEN
     RAISE EXCEPTION 'Decision cannot be rewritten' USING ERRCODE='23514'; END IF;
  NEW.executed_at:=clock_timestamp();
 ELSIF OLD.status IN('verification_failed','denied','executed_simulated') AND NEW.status='closed' THEN
  IF (NEW.identity_verified,NEW.representative_verified,NEW.decision,NEW.retention,NEW.reason_code) IS DISTINCT FROM
     (OLD.identity_verified,OLD.representative_verified,OLD.decision,OLD.retention,OLD.reason_code) THEN
     RAISE EXCEPTION 'Decision cannot be rewritten' USING ERRCODE='23514'; END IF;
  NEW.closed_at:=clock_timestamp();
 ELSE RAISE EXCEPTION 'Privacy transition unavailable' USING ERRCODE='23514';
 END IF;
 NEW.updated_at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION privacy_transition() FROM PUBLIC;
CREATE TRIGGER privacy_transition BEFORE INSERT OR UPDATE ON privacy_request_local FOR EACH ROW EXECUTE FUNCTION privacy_transition();
CREATE FUNCTION privacy_capture_history() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 INSERT INTO privacy_history_local(tenant_id,unit_id,request_id,from_status,to_status,actor_id,identity_verified,representative_verified,decision,retention,reason_code)
 VALUES(NEW.tenant_id,NEW.unit_id,NEW.id,CASE WHEN TG_OP='UPDATE' THEN OLD.status ELSE NULL END,NEW.status,ctx_actor(),NEW.identity_verified,NEW.representative_verified,NEW.decision,NEW.retention,NEW.reason_code);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION privacy_capture_history() FROM PUBLIC;
ALTER FUNCTION privacy_capture_history() OWNER TO athlyon_privacy_history_writer;
CREATE TRIGGER privacy_history AFTER INSERT OR UPDATE ON privacy_request_local FOR EACH ROW EXECUTE FUNCTION privacy_capture_history();
CREATE TRIGGER privacy_audit AFTER INSERT OR UPDATE ON privacy_request_local FOR EACH ROW EXECUTE FUNCTION audit_write();

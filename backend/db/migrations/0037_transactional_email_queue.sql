-- Offline, local payment receipt simulation. No address, email payload, token,
-- provider credential or live dispatch is stored or supported.
SET search_path=athlyon,pg_catalog;
CREATE TABLE email_queue_local(
 tenant_id uuid NOT NULL, unit_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL, payment_id uuid NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 100000000),
 template_version smallint NOT NULL DEFAULT 1 CHECK(template_version=1),
 actor_id uuid NOT NULL DEFAULT ctx_actor(), created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),
 UNIQUE(tenant_id,unit_id,event_id),UNIQUE(tenant_id,unit_id,payment_id),
 FOREIGN KEY(tenant_id,unit_id,event_id) REFERENCES operational_event(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,payment_id) REFERENCES payment(tenant_id,id)
);
CREATE TABLE email_queue_attempt_local(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 queue_id uuid NOT NULL,attempt_no smallint NOT NULL CHECK(attempt_no BETWEEN 1 AND 3),
 outcome text NOT NULL CHECK(outcome IN('accepted','rate_limited','server_error','unknown_outcome','permanent_error','blocked_source','expired')),
 attempted_at timestamptz NOT NULL DEFAULT clock_timestamp(),next_attempt_at timestamptz,
 actor_id uuid NOT NULL DEFAULT ctx_actor(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,queue_id,attempt_no),
 FOREIGN KEY(tenant_id,unit_id,queue_id) REFERENCES email_queue_local(tenant_id,unit_id,id)
);
CREATE INDEX email_queue_scope_time ON email_queue_local(tenant_id,unit_id,created_at DESC,id);
ALTER TABLE email_queue_local ENABLE ROW LEVEL SECURITY;ALTER TABLE email_queue_local FORCE ROW LEVEL SECURITY;
ALTER TABLE email_queue_attempt_local ENABLE ROW LEVEL SECURITY;ALTER TABLE email_queue_attempt_local FORCE ROW LEVEL SECURITY;
CREATE POLICY email_queue_read ON email_queue_local FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY email_queue_insert ON email_queue_local FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
CREATE POLICY email_attempt_read ON email_queue_attempt_local FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY email_attempt_insert ON email_queue_attempt_local FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
REVOKE ALL ON email_queue_local,email_queue_attempt_local FROM PUBLIC;
GRANT SELECT ON email_queue_local,email_queue_attempt_local TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,event_id,payment_id,amount_minor) ON email_queue_local TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,queue_id,attempt_no,outcome) ON email_queue_attempt_local TO athlyon_app;
CREATE FUNCTION email_queue_source_check() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM operational_event e JOIN payment p ON (p.tenant_id,p.unit_id,p.id)=(e.tenant_id,e.unit_id,e.entity_id)
 WHERE (e.tenant_id,e.unit_id,e.id)=(NEW.tenant_id,NEW.unit_id,NEW.event_id) AND p.id=NEW.payment_id
 AND e.event_type='payment.confirmed' AND e.entity_state='confirmed' AND p.status='confirmed' AND p.merchant_account_ref='fixture-no-real-merchant'
 AND p.amount_minor=NEW.amount_minor) THEN RAISE EXCEPTION 'Only matching confirmed fixture payment can queue receipt' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION email_queue_attempt_check() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE q email_queue_local; p email_queue_attempt_local; n timestamptz; valid_source boolean;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('mail-queue:'||NEW.tenant_id::text||':'||NEW.unit_id::text||':'||NEW.queue_id::text,0));
 SELECT * INTO STRICT q FROM email_queue_local WHERE (tenant_id,unit_id,id)=(NEW.tenant_id,NEW.unit_id,NEW.queue_id);
 SELECT * INTO p FROM email_queue_attempt_local WHERE (tenant_id,unit_id,queue_id)=(NEW.tenant_id,NEW.unit_id,NEW.queue_id) ORDER BY attempt_no DESC LIMIT 1;
 n:=clock_timestamp();NEW.attempted_at:=n;NEW.next_attempt_at:=NULL;
 IF NEW.attempt_no<>coalesce(p.attempt_no,0)+1 OR (p.attempt_no IS NOT NULL AND (p.next_attempt_at IS NULL OR n<p.next_attempt_at))
 THEN RAISE EXCEPTION 'Queue attempt not eligible' USING ERRCODE='23514';END IF;
 SELECT EXISTS(SELECT 1 FROM payment v WHERE (v.tenant_id,v.unit_id,v.id)=(q.tenant_id,q.unit_id,q.payment_id) AND v.status='confirmed' AND v.merchant_account_ref='fixture-no-real-merchant' AND v.amount_minor=q.amount_minor) INTO valid_source;
 -- Revalidate source and expiry at attempt time; no real sender exists.
 IF NOT valid_source THEN
  IF NEW.outcome<>'blocked_source' THEN RAISE EXCEPTION 'Fixture payment no longer eligible' USING ERRCODE='23514';END IF;
 ELSIF n>=q.created_at+interval '12 hours' THEN
  IF NEW.outcome<>'expired' THEN RAISE EXCEPTION 'Fixture queue expired' USING ERRCODE='23514';END IF;
 ELSIF NEW.outcome IN('blocked_source','expired') THEN RAISE EXCEPTION 'Review marker must match current state' USING ERRCODE='23514';
 END IF;
 IF NEW.attempt_no<3 AND NEW.outcome IN('rate_limited','server_error','unknown_outcome') THEN
  NEW.next_attempt_at:=n+CASE WHEN NEW.outcome='rate_limited' THEN interval '60 seconds' WHEN NEW.attempt_no=1 THEN interval '1 second' ELSE interval '2 seconds' END;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION email_queue_source_check(),email_queue_attempt_check() FROM PUBLIC;
CREATE TRIGGER email_queue_source_check BEFORE INSERT ON email_queue_local FOR EACH ROW EXECUTE FUNCTION email_queue_source_check();
CREATE TRIGGER email_queue_attempt_check BEFORE INSERT ON email_queue_attempt_local FOR EACH ROW EXECUTE FUNCTION email_queue_attempt_check();
CREATE TRIGGER audit_email_queue AFTER INSERT ON email_queue_local FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_email_attempt AFTER INSERT ON email_queue_attempt_local FOR EACH ROW EXECUTE FUNCTION audit_write();

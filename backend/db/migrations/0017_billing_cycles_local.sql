-- Local student recurring-billing planning. No card, mandate, provider,
-- scheduler, automatic charge, payment receipt, or entitlement renewal.
SET search_path=athlyon,pg_catalog;
CREATE TABLE billing_schedule(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,enrollment_id uuid NOT NULL,
 initial_invoice_id uuid NOT NULL,contract_id uuid NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor>0),anchor_day integer NOT NULL CHECK(anchor_day BETWEEN 1 AND 31),
 first_month date NOT NULL CHECK(extract(day FROM first_month)=1),
 opt_in_ref text NOT NULL CHECK(opt_in_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 status text NOT NULL DEFAULT 'active' CHECK(status IN('active','paused','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,enrollment_id,id),UNIQUE(tenant_id,enrollment_id),
 FOREIGN KEY(tenant_id,unit_id,enrollment_id) REFERENCES enrollment(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,enrollment_id,initial_invoice_id) REFERENCES invoice(tenant_id,unit_id,enrollment_id,id),
 FOREIGN KEY(tenant_id,contract_id) REFERENCES contract(tenant_id,id)
);
CREATE TABLE billing_cycle(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,enrollment_id uuid NOT NULL,
 schedule_id uuid NOT NULL,cycle_month date NOT NULL CHECK(extract(day FROM cycle_month)=1),due_on date NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor>0),obligation_id uuid NOT NULL,cancelled_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,enrollment_id,cycle_month),UNIQUE(tenant_id,obligation_id),
 FOREIGN KEY(tenant_id,unit_id,enrollment_id,schedule_id) REFERENCES billing_schedule(tenant_id,unit_id,enrollment_id,id),
 FOREIGN KEY(tenant_id,unit_id,obligation_id) REFERENCES finance_obligation(tenant_id,unit_id,id)
);
CREATE TABLE billing_fixture_event(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),cycle_id uuid NOT NULL,
 event_ref text NOT NULL CHECK(event_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),kind text NOT NULL CHECK(kind IN('pending','failed','confirmed')),
 recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,event_ref),
 FOREIGN KEY(tenant_id,unit_id,cycle_id) REFERENCES billing_cycle(tenant_id,unit_id,id)
);
CREATE INDEX billing_cycle_schedule ON billing_cycle(tenant_id,unit_id,schedule_id,cycle_month);
CREATE INDEX billing_event_cycle ON billing_fixture_event(tenant_id,unit_id,cycle_id);
DO $$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['billing_schedule','billing_cycle','billing_fixture_event'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('CREATE POLICY billing_owner ON %I FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,''identity.link'')) WITH CHECK(can_unit(tenant_id,unit_id,''identity.link''))',tbl);
 EXECUTE format('GRANT SELECT ON %I TO athlyon_app',tbl);
 EXECUTE format('CREATE TRIGGER audit_billing AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION audit_write()',tbl);
 END LOOP;
END $$;
-- Derived fields set only by trigger, before NOT NULL checks.
GRANT INSERT(tenant_id,unit_id,id,enrollment_id,opt_in_ref),UPDATE(status) ON billing_schedule TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,enrollment_id,schedule_id,cycle_month,due_on,amount_minor,obligation_id),UPDATE(cancelled_at) ON billing_cycle TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,cycle_id,event_ref,kind) ON billing_fixture_event TO athlyon_app;
CREATE FUNCTION billing_schedule_check() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE e enrollment; i invoice; x entitlement; co contract; tz text;
 BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('billing:'||NEW.tenant_id::text||':'||NEW.enrollment_id::text,0));
 IF TG_OP='UPDATE' THEN
 IF NEW.status=OLD.status THEN RETURN NEW; END IF;
 IF OLD.status='cancelled' OR NOT ((OLD.status='active' AND NEW.status IN('paused','cancelled')) OR (OLD.status='paused' AND NEW.status IN('active','cancelled'))) THEN
 RAISE EXCEPTION 'Invalid billing schedule transition' USING ERRCODE='23514'; END IF;
 IF NEW.status='active' AND NOT EXISTS(SELECT 1 FROM enrollment e2 JOIN student st ON (st.tenant_id,st.id)=(e2.tenant_id,e2.student_id) WHERE e2.tenant_id=NEW.tenant_id AND e2.unit_id=NEW.unit_id AND e2.id=NEW.enrollment_id AND e2.status='active' AND st.status='registered') THEN
 RAISE EXCEPTION 'Active enrollment required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END IF;
 SELECT * INTO STRICT e FROM enrollment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.enrollment_id;
 IF e.status<>'active' OR e.contract_type_snapshot<>'recurring' OR e.period_snapshot<>'monthly' OR e.amount_minor_snapshot<=0 OR NOT EXISTS(SELECT 1 FROM student st WHERE st.tenant_id=e.tenant_id AND st.id=e.student_id AND st.status='registered') THEN
 RAISE EXCEPTION 'Active paid recurring monthly enrollment required' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT co FROM contract WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND enrollment_id=e.id AND status='signed' ORDER BY template_version DESC LIMIT 1;
 SELECT * INTO STRICT i FROM invoice WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND enrollment_id=e.id AND cycle_key='initial' AND status='paid';
 SELECT * INTO STRICT x FROM entitlement WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND invoice_id=i.id AND status='active';
 SELECT timezone INTO STRICT tz FROM unit WHERE tenant_id=NEW.tenant_id AND id=NEW.unit_id;
 NEW.initial_invoice_id:=i.id; NEW.contract_id:=co.id; NEW.amount_minor:=e.amount_minor_snapshot;
 NEW.anchor_day:=extract(day FROM x.valid_from AT TIME ZONE tz)::integer;
 NEW.first_month:=date_trunc('month',x.valid_until AT TIME ZONE tz)::date;
 IF NEW.first_month<=date_trunc('month',x.valid_from AT TIME ZONE tz)::date THEN RAISE EXCEPTION 'Initial coverage overlaps cycle anchor' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END $$;
CREATE TRIGGER billing_schedule_check BEFORE INSERT OR UPDATE ON billing_schedule FOR EACH ROW EXECUTE FUNCTION billing_schedule_check();
CREATE FUNCTION billing_cycle_check() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE s billing_schedule;e enrollment;o finance_obligation;expected date;last_month date;
 BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('billing:'||NEW.tenant_id::text||':'||NEW.enrollment_id::text,0));
 IF TG_OP='UPDATE' THEN
 IF OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL THEN RAISE EXCEPTION 'Billing cycle cancellation terminal' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT o FROM finance_obligation WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.obligation_id;
 IF o.cancelled_at IS NULL THEN RAISE EXCEPTION 'Linked obligation cancellation required' USING ERRCODE='23514'; END IF;
 NEW.cancelled_at:=now(); RETURN NEW;
 END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Read committed required' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT s FROM billing_schedule WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.schedule_id;
 SELECT * INTO STRICT e FROM enrollment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.enrollment_id;
 IF s.enrollment_id<>e.id OR s.status<>'active' OR e.status<>'active' OR NOT EXISTS(SELECT 1 FROM student st WHERE st.tenant_id=e.tenant_id AND st.id=e.student_id AND st.status='registered') OR NOT EXISTS(
 SELECT 1 FROM contract c WHERE c.tenant_id=s.tenant_id AND c.unit_id=s.unit_id AND c.id=s.contract_id AND c.status='signed'
 ) OR NOT EXISTS(SELECT 1 FROM invoice i WHERE i.tenant_id=s.tenant_id AND i.unit_id=s.unit_id AND i.id=s.initial_invoice_id AND i.status='paid')
 THEN RAISE EXCEPTION 'Billing schedule or enrollment unavailable' USING ERRCODE='23514'; END IF;
 SELECT max(cycle_month) INTO last_month FROM billing_cycle WHERE tenant_id=s.tenant_id AND unit_id=s.unit_id AND schedule_id=s.id;
 expected:=coalesce((last_month+interval '1 month')::date,s.first_month);
 IF NEW.cycle_month<>expected OR NEW.due_on<>finance_due(expected,s.anchor_day) OR NEW.amount_minor<>s.amount_minor OR
 (e.ends_on IS NOT NULL AND NEW.due_on>e.ends_on) THEN RAISE EXCEPTION 'Invalid billing cycle calendar or snapshot' USING ERRCODE='23514'; END IF;
 SELECT * INTO STRICT o FROM finance_obligation WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.obligation_id;
 IF o.direction<>'receivable' OR o.amount_minor<>s.amount_minor OR o.competence_on<>NEW.cycle_month OR o.due_on<>NEW.due_on OR o.recurrence_id IS NOT NULL OR o.cancelled_at IS NOT NULL OR o.category<>'billing_fixture' OR o.label<>('Mensalidade local '||s.id::text||' '||to_char(expected,'YYYY-MM'))
 THEN RAISE EXCEPTION 'Billing obligation mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END $$;
CREATE TRIGGER billing_cycle_check BEFORE INSERT OR UPDATE ON billing_cycle FOR EACH ROW EXECUTE FUNCTION billing_cycle_check();
CREATE FUNCTION billing_generate_cycle(p_tenant uuid,p_unit uuid,p_schedule uuid,p_month date) RETURNS billing_cycle
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE s billing_schedule; existing billing_cycle; o_id uuid:=gen_random_uuid(); c_id uuid:=gen_random_uuid(); due date;
 BEGIN
 SELECT * INTO STRICT s FROM billing_schedule WHERE tenant_id=p_tenant AND unit_id=p_unit AND id=p_schedule;
 PERFORM pg_advisory_xact_lock(hashtextextended('billing:'||s.tenant_id::text||':'||s.enrollment_id::text,0));
 SELECT * INTO existing FROM billing_cycle WHERE tenant_id=p_tenant AND unit_id=p_unit AND schedule_id=p_schedule AND cycle_month=p_month;
 IF FOUND THEN RETURN existing; END IF;
 due:=finance_due(p_month,s.anchor_day);
 INSERT INTO finance_obligation(tenant_id,unit_id,id,direction,label,category,amount_minor,competence_on,due_on)
 VALUES(p_tenant,p_unit,o_id,'receivable','Mensalidade local '||s.id::text||' '||to_char(p_month,'YYYY-MM'),'billing_fixture',s.amount_minor,p_month,due);
 INSERT INTO billing_cycle(tenant_id,unit_id,id,enrollment_id,schedule_id,cycle_month,due_on,amount_minor,obligation_id)
 VALUES(p_tenant,p_unit,c_id,s.enrollment_id,p_schedule,p_month,due,s.amount_minor,o_id) RETURNING * INTO existing;
 RETURN existing;
 END $$;
CREATE FUNCTION billing_cancel_cycle(p_tenant uuid,p_unit uuid,p_cycle uuid) RETURNS billing_cycle
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE c billing_cycle;
 BEGIN
 SELECT * INTO STRICT c FROM billing_cycle WHERE tenant_id=p_tenant AND unit_id=p_unit AND id=p_cycle;
 PERFORM pg_advisory_xact_lock(hashtextextended('billing:'||c.tenant_id::text||':'||c.enrollment_id::text,0));
 IF c.cancelled_at IS NOT NULL THEN RETURN c; END IF;
 UPDATE finance_obligation SET cancelled_at=now() WHERE tenant_id=p_tenant AND unit_id=p_unit AND id=c.obligation_id AND cancelled_at IS NULL;
 UPDATE billing_cycle SET cancelled_at=now() WHERE tenant_id=p_tenant AND unit_id=p_unit AND id=p_cycle RETURNING * INTO c;
 RETURN c;
 END $$;
-- Keep cancellation synchronized even if finance obligation was explicitly
-- cancelled through finance route; cycle display derives both records.
-- No event can wake a schedule or update a finance obligation/entitlement.
REVOKE ALL ON FUNCTION billing_schedule_check(),billing_cycle_check(),billing_generate_cycle(uuid,uuid,uuid,date),billing_cancel_cycle(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION billing_generate_cycle(uuid,uuid,uuid,date),billing_cancel_cycle(uuid,uuid,uuid) TO athlyon_app;

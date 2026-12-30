-- Local-only evidence registry for student-facing in-person payment fixtures.
-- No ledger, invoice, membership, access, SaaS, device or PSP side effects.
SET search_path=athlyon,pg_catalog;
CREATE TABLE merchantpay_account(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,company_id uuid NOT NULL,
 provider text NOT NULL CHECK(provider IN('stone','pagarme','cielo','getnet','rede','mercadopago','pagbank','asaas','vindi','stripe','efi')),
 channel text NOT NULL CHECK(channel IN('online','in_person')),
 is_default boolean NOT NULL DEFAULT false,
 account_ref text NOT NULL CHECK(account_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 readiness text NOT NULL DEFAULT 'not_started' CHECK(readiness IN('not_started','local_checklist','awaiting_homologation')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,provider,channel,account_ref),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 FOREIGN KEY(tenant_id,company_id) REFERENCES company(tenant_id,id)
);
CREATE UNIQUE INDEX merchantpay_default_channel ON merchantpay_account(tenant_id,unit_id,channel) WHERE is_default;
CREATE TABLE merchantpay_terminal(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,account_id uuid NOT NULL,
 terminal_ref text NOT NULL CHECK(terminal_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),enabled boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,account_id,id),UNIQUE(tenant_id,unit_id,account_id,terminal_ref),
 FOREIGN KEY(tenant_id,unit_id,account_id) REFERENCES merchantpay_account(tenant_id,unit_id,id)
);
CREATE TABLE merchantpay_order(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,account_id uuid NOT NULL,terminal_id uuid NOT NULL,
 order_ref text NOT NULL CHECK(order_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 amount_minor integer NOT NULL CHECK(amount_minor BETWEEN 1 AND 100000000),method text NOT NULL CHECK(method IN('credit','debit','pix')),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,order_ref),
 FOREIGN KEY(tenant_id,unit_id,account_id,terminal_id) REFERENCES merchantpay_terminal(tenant_id,unit_id,account_id,id)
);
CREATE TABLE merchantpay_outcome(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,event_ref text NOT NULL CHECK(event_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 outcome text NOT NULL CHECK(outcome IN('confirmed','declined','ambiguous')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,event_ref),
 FOREIGN KEY(tenant_id,unit_id,order_id) REFERENCES merchantpay_order(tenant_id,unit_id,id)
);
CREATE INDEX merchantpay_outcome_order ON merchantpay_outcome(tenant_id,unit_id,order_id,created_at DESC,id DESC);
CREATE TABLE merchantpay_receipt(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,order_id uuid NOT NULL,
 receipt_ref text NOT NULL CHECK(receipt_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),amount_minor integer NOT NULL CHECK(amount_minor BETWEEN 1 AND 100000000),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,order_id),UNIQUE(tenant_id,receipt_ref),
 FOREIGN KEY(tenant_id,unit_id,order_id) REFERENCES merchantpay_order(tenant_id,unit_id,id)
);
DO $$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['merchantpay_account','merchantpay_terminal','merchantpay_order','merchantpay_outcome','merchantpay_receipt'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('CREATE POLICY merchantpay_scope ON %I FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,''identity.link'')) WITH CHECK(can_unit(tenant_id,unit_id,''identity.link''))',tbl);
 EXECUTE format('GRANT SELECT ON %I TO athlyon_app',tbl);
 EXECUTE format('CREATE TRIGGER audit_merchantpay AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION audit_write()',tbl);
 END LOOP; END $$;
GRANT INSERT(tenant_id,unit_id,id,company_id,provider,channel,account_ref),UPDATE(readiness,is_default) ON merchantpay_account TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,account_id,terminal_ref),UPDATE(enabled) ON merchantpay_terminal TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,account_id,terminal_id,order_ref,amount_minor,method) ON merchantpay_order TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,order_id,event_ref,outcome) ON merchantpay_outcome TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,order_id,receipt_ref,amount_minor) ON merchantpay_receipt TO athlyon_app;
CREATE FUNCTION merchantpay_account_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM unit u WHERE u.tenant_id=NEW.tenant_id AND u.id=NEW.unit_id AND u.company_id=NEW.company_id)
 THEN RAISE EXCEPTION 'Company must reference selected unit' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER merchantpay_account_guard BEFORE INSERT ON merchantpay_account FOR EACH ROW EXECUTE FUNCTION merchantpay_account_guard();
CREATE FUNCTION merchantpay_terminal_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM merchantpay_account a WHERE a.tenant_id=NEW.tenant_id AND a.unit_id=NEW.unit_id AND a.id=NEW.account_id AND a.channel='in_person') THEN RAISE EXCEPTION 'Presential account required' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text||':terminal:'||NEW.id::text,0)); END IF;
 IF TG_OP='UPDATE' AND NOT OLD.enabled AND NEW.enabled THEN RAISE EXCEPTION 'Disabled terminal preserved' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER merchantpay_terminal_guard BEFORE INSERT OR UPDATE ON merchantpay_terminal FOR EACH ROW EXECUTE FUNCTION merchantpay_terminal_guard();
CREATE FUNCTION merchantpay_order_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text||':terminal:'||NEW.terminal_id::text,0));
 IF NOT EXISTS(SELECT 1 FROM merchantpay_terminal t WHERE t.tenant_id=NEW.tenant_id AND t.unit_id=NEW.unit_id AND t.account_id=NEW.account_id AND t.id=NEW.terminal_id AND t.enabled)
 THEN RAISE EXCEPTION 'Enabled scoped terminal required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER merchantpay_order_guard BEFORE INSERT ON merchantpay_order FOR EACH ROW EXECUTE FUNCTION merchantpay_order_guard();
CREATE FUNCTION merchantpay_event_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE existing text; expected integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text||':'||NEW.order_id::text,0));
 SELECT amount_minor INTO expected FROM merchantpay_order o WHERE o.tenant_id=NEW.tenant_id AND o.unit_id=NEW.unit_id AND o.id=NEW.order_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown scoped order' USING ERRCODE='23514'; END IF;
 SELECT e.outcome INTO existing FROM merchantpay_outcome e WHERE e.tenant_id=NEW.tenant_id AND e.unit_id=NEW.unit_id AND e.order_id=NEW.order_id ORDER BY e.created_at DESC,e.id DESC LIMIT 1;
 IF TG_TABLE_NAME='merchantpay_outcome' THEN
 IF existing IN('confirmed','declined') THEN RAISE EXCEPTION 'Terminal outcome preserved' USING ERRCODE='23514'; END IF;
 ELSE
 IF existing IS DISTINCT FROM 'confirmed' OR NEW.amount_minor<>expected THEN RAISE EXCEPTION 'Exact confirmed fixture receipt required' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER merchantpay_outcome_guard BEFORE INSERT ON merchantpay_outcome FOR EACH ROW EXECUTE FUNCTION merchantpay_event_guard();
CREATE TRIGGER merchantpay_receipt_guard BEFORE INSERT ON merchantpay_receipt FOR EACH ROW EXECUTE FUNCTION merchantpay_event_guard();
REVOKE ALL ON FUNCTION merchantpay_account_guard(),merchantpay_terminal_guard(),merchantpay_order_guard(),merchantpay_event_guard() FROM PUBLIC;
-- Manual hypothetical fee proposals. No provider quote or real rate assertion.
CREATE TABLE merchantpay_quote(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,account_id uuid NOT NULL,
 quote_ref text NOT NULL CHECK(quote_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 method text NOT NULL CHECK(method IN('credit','debit','pix')),
 basis_points integer NOT NULL CHECK(basis_points BETWEEN 0 AND 10000),
 fixed_minor integer NOT NULL CHECK(fixed_minor BETWEEN 0 AND 100000000),
 payout_days integer NOT NULL CHECK(payout_days BETWEEN 0 AND 365),
 sample_amount_minor integer NOT NULL CHECK(sample_amount_minor BETWEEN 1 AND 100000000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,quote_ref),
 FOREIGN KEY(tenant_id,unit_id,account_id) REFERENCES merchantpay_account(tenant_id,unit_id,id)
);
ALTER TABLE merchantpay_quote ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchantpay_quote FORCE ROW LEVEL SECURITY;
CREATE POLICY merchantpay_scope ON merchantpay_quote FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
GRANT SELECT,INSERT(tenant_id,unit_id,id,account_id,quote_ref,method,basis_points,fixed_minor,payout_days,sample_amount_minor) ON merchantpay_quote TO athlyon_app;
CREATE TRIGGER audit_merchantpay AFTER INSERT ON merchantpay_quote FOR EACH ROW EXECUTE FUNCTION audit_write();

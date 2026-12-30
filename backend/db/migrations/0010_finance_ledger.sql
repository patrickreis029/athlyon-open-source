-- Synthetic financial subledger/cashbook foundation. Not double-entry general
-- ledger, PSP, bank feed, payroll, fiscal, or authority to transfer funds.
SET search_path = athlyon, pg_catalog;
CREATE TABLE finance_account(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
 kind text NOT NULL CHECK(kind IN('cash','bank')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,name),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE TABLE finance_recurrence(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,
 direction text NOT NULL CHECK(direction IN('payable','receivable')),
 label text NOT NULL CHECK(length(trim(label)) BETWEEN 1 AND 150),
 category text NOT NULL CHECK(length(trim(category)) BETWEEN 1 AND 80),
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 100000000),
 monthly_day integer NOT NULL CHECK(monthly_day BETWEEN 1 AND 31),
 starts_on date NOT NULL,ends_on date NOT NULL CHECK(ends_on>=starts_on),
 revoked_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE TABLE finance_obligation(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,
 direction text NOT NULL CHECK(direction IN('payable','receivable')),
 label text NOT NULL CHECK(length(trim(label)) BETWEEN 1 AND 150),
 category text NOT NULL CHECK(length(trim(category)) BETWEEN 1 AND 80),
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 100000000),
 competence_on date NOT NULL,due_on date NOT NULL,
 recurrence_id uuid,cycle_month date,
 cancelled_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,recurrence_id,cycle_month),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id,recurrence_id) REFERENCES finance_recurrence(tenant_id,unit_id,id),
 CHECK((recurrence_id IS NULL)=(cycle_month IS NULL)),
 CHECK(cycle_month IS NULL OR extract(day from cycle_month)=1)
);
CREATE TABLE finance_cash_session(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,account_id uuid NOT NULL,
 opening_count_minor bigint NOT NULL CHECK(opening_count_minor BETWEEN 0 AND 100000000),
 closing_count_minor bigint CHECK(closing_count_minor BETWEEN 0 AND 100000000),
 expected_closing_minor bigint,opened_at timestamptz NOT NULL DEFAULT now(),closed_at timestamptz,
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),
 UNIQUE(tenant_id,unit_id,account_id,id),
 FOREIGN KEY(tenant_id,unit_id,account_id) REFERENCES finance_account(tenant_id,unit_id,id),
 CHECK((closed_at IS NULL AND closing_count_minor IS NULL AND expected_closing_minor IS NULL)
    OR(closed_at IS NOT NULL AND closing_count_minor IS NOT NULL AND expected_closing_minor IS NOT NULL))
);
CREATE UNIQUE INDEX finance_one_open_cash_session ON finance_cash_session(tenant_id,account_id) WHERE closed_at IS NULL;
CREATE TABLE finance_posting(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,account_id uuid NOT NULL,cash_session_id uuid,
 kind text NOT NULL CHECK(kind IN('obligation_settlement','obligation_reversal','invoice_settlement','invoice_refund')),
 direction text NOT NULL CHECK(direction IN('in','out')),
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
 gross_minor bigint NOT NULL CHECK(gross_minor BETWEEN 1 AND 9007199254740991),
 fee_minor bigint NOT NULL DEFAULT 0 CHECK(fee_minor>=0),
 obligation_id uuid,invoice_id uuid,reversal_of uuid,
 posted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,reversal_of),
 FOREIGN KEY(tenant_id,unit_id,account_id) REFERENCES finance_account(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,account_id,cash_session_id) REFERENCES finance_cash_session(tenant_id,unit_id,account_id,id),
 FOREIGN KEY(tenant_id,unit_id,obligation_id) REFERENCES finance_obligation(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,invoice_id) REFERENCES invoice(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,reversal_of) REFERENCES finance_posting(tenant_id,unit_id,id),
 CHECK(gross_minor=amount_minor+fee_minor),
 CHECK((obligation_id IS NOT NULL AND invoice_id IS NULL AND kind IN('obligation_settlement','obligation_reversal'))
  OR (obligation_id IS NULL AND invoice_id IS NOT NULL AND kind IN('invoice_settlement','invoice_refund'))),
 CHECK((reversal_of IS NOT NULL)=(kind='obligation_reversal')),
 CHECK(kind='invoice_settlement' OR fee_minor=0)
);
CREATE UNIQUE INDEX finance_invoice_settlement_once ON finance_posting(tenant_id,invoice_id,kind) WHERE invoice_id IS NOT NULL;
CREATE INDEX finance_posting_obligation ON finance_posting(tenant_id,obligation_id);
CREATE INDEX finance_posting_date ON finance_posting(tenant_id,unit_id,posted_at);
CREATE TABLE finance_reconciliation(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,posting_id uuid NOT NULL,
 statement_ref text NOT NULL CHECK(statement_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 amount_minor bigint NOT NULL CHECK(amount_minor>0),direction text NOT NULL CHECK(direction IN('in','out')),
 statement_on date NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,posting_id),UNIQUE(tenant_id,unit_id,statement_ref),
 FOREIGN KEY(tenant_id,unit_id,posting_id) REFERENCES finance_posting(tenant_id,unit_id,id)
);
-- Scoped privileges: no update/delete cashbook postings, no external access.
DO $$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['finance_account','finance_recurrence','finance_obligation','finance_cash_session','finance_posting','finance_reconciliation']
 LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('CREATE POLICY owner_scope ON %I FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,''identity.link'')) WITH CHECK(can_unit(tenant_id,unit_id,''identity.link''))',tbl);
 EXECUTE format('GRANT SELECT ON %I TO athlyon_app',tbl);
 EXECUTE format('CREATE TRIGGER audit_finance AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION audit_write()',tbl);
 END LOOP;
END $$;
GRANT INSERT(tenant_id,unit_id,id,name,kind) ON finance_account TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,direction,label,category,amount_minor,monthly_day,starts_on,ends_on),UPDATE(revoked_at) ON finance_recurrence TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,direction,label,category,amount_minor,competence_on,due_on,recurrence_id,cycle_month),UPDATE(cancelled_at) ON finance_obligation TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,account_id,opening_count_minor),UPDATE(closed_at,closing_count_minor) ON finance_cash_session TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,account_id,cash_session_id,kind,direction,amount_minor,gross_minor,fee_minor,obligation_id,invoice_id,reversal_of) ON finance_posting TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,posting_id,statement_ref,amount_minor,direction,statement_on) ON finance_reconciliation TO athlyon_app;
-- Recurrence generator is explicit, not a scheduler or automatic payment.
CREATE FUNCTION finance_due(p_month date,p_day integer) RETURNS date LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT p_month + (LEAST(p_day,extract(day from (p_month+interval '1 month - 1 day'))::integer)-1)
$$;
REVOKE ALL ON FUNCTION finance_due(date,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION finance_due(date,integer) TO athlyon_app;
CREATE FUNCTION finance_check_recurrence() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE r finance_recurrence;
 BEGIN
 IF NEW.recurrence_id IS NOT NULL THEN
 SELECT * INTO STRICT r FROM finance_recurrence WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.recurrence_id;
 IF r.revoked_at IS NOT NULL OR NEW.direction<>r.direction OR NEW.amount_minor<>r.amount_minor OR NEW.label<>r.label OR NEW.category<>r.category
 OR NEW.competence_on<>NEW.cycle_month OR NEW.due_on<>finance_due(NEW.cycle_month,r.monthly_day)
 OR NEW.due_on NOT BETWEEN r.starts_on AND r.ends_on THEN
 RAISE EXCEPTION 'Invalid recurrence occurrence' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
 END $$;
CREATE TRIGGER finance_check_recurrence BEFORE INSERT ON finance_obligation FOR EACH ROW EXECUTE FUNCTION finance_check_recurrence();
CREATE FUNCTION finance_revoke_once() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 BEGIN
 IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL THEN RAISE EXCEPTION 'Recurrence revocation terminal' USING ERRCODE='23514'; END IF;
 NEW.revoked_at:=now(); RETURN NEW;
 END $$;
CREATE TRIGGER finance_revoke_once BEFORE UPDATE ON finance_recurrence FOR EACH ROW EXECUTE FUNCTION finance_revoke_once();
CREATE FUNCTION finance_cancel_once() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE settled bigint;
 BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('fin-obligation:'||OLD.tenant_id::text||':'||OLD.id::text,0));
 SELECT coalesce(sum(CASE WHEN kind='obligation_settlement' THEN amount_minor ELSE -amount_minor END),0) INTO settled FROM finance_posting WHERE tenant_id=OLD.tenant_id AND unit_id=OLD.unit_id AND obligation_id=OLD.id;
 IF OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL OR settled<>0 THEN RAISE EXCEPTION 'Obligation cannot be cancelled' USING ERRCODE='23514'; END IF;
 NEW.cancelled_at:=now(); RETURN NEW;
 END $$;
CREATE TRIGGER finance_cancel_once BEFORE UPDATE ON finance_obligation FOR EACH ROW EXECUTE FUNCTION finance_cancel_once();
CREATE FUNCTION finance_cash_validate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE ak text; net bigint;
 BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('fin-account:'||NEW.tenant_id::text||':'||NEW.account_id::text,0));
 SELECT kind INTO STRICT ak FROM finance_account WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.account_id;
 IF ak<>'cash' THEN RAISE EXCEPTION 'Cash session requires cash account' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
 IF OLD.closed_at IS NOT NULL OR NEW.closed_at IS NULL OR NEW.closing_count_minor IS NULL THEN RAISE EXCEPTION 'Cash closing terminal' USING ERRCODE='23514'; END IF;
 SELECT coalesce(sum(CASE WHEN direction='in' THEN amount_minor ELSE -amount_minor END),0) INTO net FROM finance_posting WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND cash_session_id=NEW.id;
 NEW.expected_closing_minor:=NEW.opening_count_minor+net; NEW.closed_at:=now();
 END IF;
 RETURN NEW;
 END $$;
CREATE TRIGGER finance_cash_validate BEFORE INSERT OR UPDATE ON finance_cash_session FOR EACH ROW EXECUTE FUNCTION finance_cash_validate();
CREATE FUNCTION finance_posting_validate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE ak text;o finance_obligation; prior finance_posting; iv invoice; p payment; settled bigint;
 BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Read committed required' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fin-account:'||NEW.tenant_id::text||':'||NEW.account_id::text,0));
 SELECT kind INTO STRICT ak FROM finance_account WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.account_id;
 IF (ak='cash' AND (NEW.cash_session_id IS NULL OR NOT EXISTS(SELECT 1 FROM finance_cash_session WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.cash_session_id AND account_id=NEW.account_id AND closed_at IS NULL)))
 OR (ak='bank' AND NEW.cash_session_id IS NOT NULL) THEN RAISE EXCEPTION 'Cash posting requires matching open session' USING ERRCODE='23514'; END IF;
 IF NEW.obligation_id IS NOT NULL THEN
 PERFORM pg_advisory_xact_lock(hashtextextended('fin-obligation:'||NEW.tenant_id::text||':'||NEW.obligation_id::text,0));
 SELECT * INTO STRICT o FROM finance_obligation WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.obligation_id;
 IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Obligation cancelled' USING ERRCODE='23514'; END IF;
 IF NEW.kind='obligation_settlement' THEN
 SELECT coalesce(sum(CASE WHEN kind='obligation_settlement' THEN amount_minor ELSE -amount_minor END),0) INTO settled FROM finance_posting WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND obligation_id=NEW.obligation_id;
 IF NEW.direction<>(CASE WHEN o.direction='receivable' THEN 'in' ELSE 'out' END) OR NEW.amount_minor>o.amount_minor-settled THEN RAISE EXCEPTION 'Obligation settlement exceeds balance or direction differs' USING ERRCODE='23514'; END IF;
 ELSE
 SELECT * INTO STRICT prior FROM finance_posting WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.reversal_of;
 IF prior.kind<>'obligation_settlement' OR prior.obligation_id<>NEW.obligation_id OR prior.account_id<>NEW.account_id OR prior.amount_minor<>NEW.amount_minor OR prior.direction=NEW.direction THEN RAISE EXCEPTION 'Invalid full reversal' USING ERRCODE='23514'; END IF;
 END IF;
 ELSE
 IF ak<>'bank' THEN RAISE EXCEPTION 'Invoice settlement fixture requires bank account' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fin-invoice:'||NEW.tenant_id::text||':'||NEW.invoice_id::text,0));
 SELECT * INTO STRICT iv FROM invoice WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.invoice_id;
 SELECT * INTO STRICT p FROM payment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND invoice_id=NEW.invoice_id;
 IF NEW.gross_minor<>iv.amount_minor OR p.amount_minor<>iv.amount_minor THEN RAISE EXCEPTION 'Invoice amount mismatch' USING ERRCODE='23514'; END IF;
 IF NEW.kind='invoice_settlement' THEN
 IF iv.status<>'paid' OR p.status<>'confirmed' OR NEW.direction<>'in' THEN RAISE EXCEPTION 'Confirmed invoice and payment required' USING ERRCODE='23514'; END IF;
 ELSE
 SELECT * INTO STRICT prior FROM finance_posting WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND invoice_id=NEW.invoice_id AND kind='invoice_settlement';
 IF iv.status<>'refunded' OR p.status<>'refunded' OR NEW.direction<>'out' OR prior.account_id<>NEW.account_id THEN RAISE EXCEPTION 'Confirmed refund and original account required' USING ERRCODE='23514'; END IF;
 END IF;
 END IF;
 RETURN NEW;
 END $$;
CREATE TRIGGER finance_posting_validate BEFORE INSERT ON finance_posting FOR EACH ROW EXECUTE FUNCTION finance_posting_validate();
CREATE FUNCTION finance_reconciliation_validate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE p finance_posting; ak text;
 BEGIN
 SELECT * INTO STRICT p FROM finance_posting WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.posting_id;
 SELECT kind INTO STRICT ak FROM finance_account WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=p.account_id;
 IF ak<>'bank' OR p.amount_minor<>NEW.amount_minor OR p.direction<>NEW.direction THEN RAISE EXCEPTION 'Exact bank statement match required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END $$;
CREATE TRIGGER finance_reconciliation_validate BEFORE INSERT ON finance_reconciliation FOR EACH ROW EXECUTE FUNCTION finance_reconciliation_validate();
REVOKE ALL ON FUNCTION finance_check_recurrence(),finance_revoke_once(),finance_cancel_once(),finance_cash_validate(),finance_posting_validate(),finance_reconciliation_validate() FROM PUBLIC;

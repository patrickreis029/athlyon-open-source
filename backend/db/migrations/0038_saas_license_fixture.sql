-- Commercial SaaS local fixture only. No student ledger, payment provider,
-- persisted platform enablement, or actual service access is affected.
SET search_path=athlyon,pg_catalog;
CREATE TABLE saas_license_obligation(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,company_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 calculation_id uuid NOT NULL,policy_id uuid NOT NULL,policy_version integer NOT NULL,clause_hash text NOT NULL,
 cnpj text NOT NULL,competence date NOT NULL,amount_minor bigint NOT NULL CHECK(amount_minor>0),
 valid_from date NOT NULL,valid_until date NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,company_id,id),UNIQUE(tenant_id,company_id,calculation_id),
 UNIQUE(tenant_id,company_id,competence),FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 FOREIGN KEY(tenant_id,calculation_id) REFERENCES saas_commercial_calculation(tenant_id,id),
 FOREIGN KEY(tenant_id,company_id,policy_id) REFERENCES saas_commercial_policy(tenant_id,company_id,id),
 CHECK(valid_from=competence AND valid_until=(competence+interval '1 month')::date),
 CHECK(clause_hash ~ '^[a-f0-9]{64}$')
);
CREATE TABLE saas_license_event(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,company_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 obligation_id uuid NOT NULL,event_ref text NOT NULL CHECK(event_ref ~ '^DEMO-[A-Z0-9_-]{1,60}$'),
 kind text NOT NULL CHECK(kind IN('confirmed','refunded')),amount_minor bigint NOT NULL CHECK(amount_minor>0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,company_id,event_ref),UNIQUE(tenant_id,company_id,obligation_id,kind),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 FOREIGN KEY(tenant_id,company_id,obligation_id) REFERENCES saas_license_obligation(tenant_id,company_id,id)
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['saas_license_obligation','saas_license_event'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY saas_license_read ON %I FOR SELECT TO athlyon_app USING(tenant_id=ctx_tenant() AND company_id IN(SELECT s.company_id FROM saas_company_scope() s))',t);
 EXECUTE format('CREATE POLICY saas_license_insert ON %I FOR INSERT TO athlyon_app WITH CHECK(tenant_id=ctx_tenant() AND unit_id=ctx_unit() AND company_id IN(SELECT s.company_id FROM saas_company_scope() s))',t);
 EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);EXECUTE format('GRANT SELECT ON %I TO athlyon_app',t);
 END LOOP;END $$;
GRANT INSERT(tenant_id,unit_id,company_id,id,calculation_id) ON saas_license_obligation TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,company_id,id,obligation_id,event_ref,kind,amount_minor) ON saas_license_event TO athlyon_app;
CREATE FUNCTION saas_license_obligation_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE calc saas_commercial_calculation%ROWTYPE; p saas_commercial_policy%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM saas_company_scope() s WHERE s.company_id=NEW.company_id) THEN RAISE EXCEPTION 'Invalid commercial scope' USING ERRCODE='23514'; END IF;
 SELECT * INTO calc FROM saas_commercial_calculation WHERE tenant_id=NEW.tenant_id AND company_id=NEW.company_id AND id=NEW.calculation_id;
 IF calc.id IS NULL OR calc.total_minor IS NULL OR calc.total_minor<=0 OR cardinality(calc.quote_units)<>0 THEN RAISE EXCEPTION 'Complete positive calculation required' USING ERRCODE='23514'; END IF;
 SELECT * INTO p FROM saas_commercial_policy WHERE tenant_id=calc.tenant_id AND company_id=calc.company_id AND id=calc.policy_id;
 IF p.id IS NULL OR calc.policy_version<>p.version OR NOT EXISTS(SELECT 1 FROM saas_commercial_acceptance a WHERE a.tenant_id=calc.tenant_id AND a.company_id=calc.company_id AND a.policy_id=p.id AND a.clause_hash=p.clause_hash AND a.policy_version=p.version) THEN
 RAISE EXCEPTION 'Accepted policy snapshot required' USING ERRCODE='23514'; END IF;
 NEW.policy_id:=p.id;NEW.policy_version:=p.version;NEW.clause_hash:=p.clause_hash;NEW.cnpj:=calc.cnpj;
 NEW.competence:=calc.competence;NEW.amount_minor:=calc.total_minor;NEW.valid_from:=calc.competence;NEW.valid_until:=(calc.competence+interval '1 month')::date;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_license_obligation_guard BEFORE INSERT ON saas_license_obligation FOR EACH ROW EXECUTE FUNCTION saas_license_obligation_guard();
CREATE FUNCTION saas_license_event_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE ob saas_license_obligation%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text||':saas-license:'||NEW.obligation_id::text,0));
 SELECT * INTO ob FROM saas_license_obligation WHERE tenant_id=NEW.tenant_id AND company_id=NEW.company_id AND id=NEW.obligation_id;
 IF ob.id IS NULL OR NEW.amount_minor<>ob.amount_minor THEN RAISE EXCEPTION 'Exact obligation amount required' USING ERRCODE='23514'; END IF;
 IF NEW.kind='refunded' AND NOT EXISTS(SELECT 1 FROM saas_license_event e WHERE e.tenant_id=NEW.tenant_id AND e.company_id=NEW.company_id AND e.obligation_id=ob.id AND e.kind='confirmed') THEN
 RAISE EXCEPTION 'Prior confirmation required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_license_event_guard BEFORE INSERT ON saas_license_event FOR EACH ROW EXECUTE FUNCTION saas_license_event_guard();
REVOKE ALL ON FUNCTION saas_license_obligation_guard(),saas_license_event_guard() FROM PUBLIC;
CREATE TRIGGER audit_saas_license_obligation AFTER INSERT ON saas_license_obligation FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_saas_license_event AFTER INSERT ON saas_license_event FOR EACH ROW EXECUTE FUNCTION audit_write();

-- Commercial SaaS fixture (not student billing). Immutable policy/acceptance/calculation.
-- Restricted scope helper obtains company unit inventory despite per-unit app RLS.
CREATE ROLE athlyon_saas_scope_reader NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_saas_scope_reader;
GRANT EXECUTE ON FUNCTION ctx_tenant(),ctx_unit(),ctx_actor() TO athlyon_saas_scope_reader;
GRANT SELECT ON unit,company,membership,principal TO athlyon_saas_scope_reader;
CREATE POLICY saas_scope_units ON unit FOR SELECT TO athlyon_saas_scope_reader USING(tenant_id=ctx_tenant());
CREATE POLICY saas_scope_companies ON company FOR SELECT TO athlyon_saas_scope_reader USING(tenant_id=ctx_tenant());
CREATE POLICY saas_scope_membership ON membership FOR SELECT TO athlyon_saas_scope_reader USING(tenant_id=ctx_tenant() AND principal_id=ctx_actor() AND enabled);
CREATE POLICY saas_scope_principal ON principal FOR SELECT TO athlyon_saas_scope_reader USING(id=ctx_actor() AND enabled);
CREATE FUNCTION saas_company_scope() RETURNS TABLE(company_id uuid,cnpj text,unit_ids uuid[]) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,athlyon AS $$
 SELECT co.id,co.cnpj,ARRAY(SELECT u.id FROM unit u WHERE u.tenant_id=co.tenant_id AND u.company_id=co.id ORDER BY u.id)
 FROM unit anchor JOIN company co ON co.tenant_id=anchor.tenant_id AND co.id=anchor.company_id
 WHERE anchor.tenant_id=ctx_tenant() AND anchor.id=ctx_unit() AND co.cnpj ~ '^DEMO[A-Z0-9]{8}[0-9]{2}$'
 AND EXISTS(SELECT 1 FROM membership m JOIN principal p ON p.id=m.principal_id AND p.enabled WHERE m.tenant_id=anchor.tenant_id AND m.principal_id=ctx_actor() AND m.enabled AND m.role_name='owner' AND m.unit_id IS NULL)
$$;
ALTER FUNCTION saas_company_scope() OWNER TO athlyon_saas_scope_reader;
REVOKE ALL ON FUNCTION saas_company_scope() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION saas_company_scope() TO athlyon_app;

CREATE TABLE saas_commercial_policy (
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,company_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 version integer NOT NULL CHECK(version>0),effective_from date NOT NULL CHECK(EXTRACT(DAY FROM effective_from)=1),
 monthly_fee_minor bigint NOT NULL DEFAULT 10000 CHECK(monthly_fee_minor BETWEEN 0 AND 100000000),active_limit integer NOT NULL DEFAULT 100 CHECK(active_limit BETWEEN 1 AND 1000000),setup_fee_minor bigint NOT NULL DEFAULT 0 CHECK(setup_fee_minor=0),clause_text text NOT NULL,clause_hash text NOT NULL CHECK(clause_hash=encode(sha256(convert_to(clause_text,'UTF8')),'hex')),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,company_id,id),UNIQUE(tenant_id,company_id,version),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),FOREIGN KEY(tenant_id,company_id) REFERENCES company(tenant_id,id)
);
CREATE TABLE saas_commercial_acceptance (
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,company_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 policy_id uuid NOT NULL,representative_id uuid NOT NULL REFERENCES principal(id),acceptance_ref text NOT NULL CHECK(acceptance_ref ~ '^DEMO-[A-Z0-9_-]{1,60}$'),
 clause_hash text NOT NULL,policy_version integer NOT NULL,accepted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,company_id,policy_id),UNIQUE(tenant_id,company_id,acceptance_ref),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 FOREIGN KEY(tenant_id,company_id,policy_id) REFERENCES saas_commercial_policy(tenant_id,company_id,id)
);
CREATE TABLE saas_commercial_calculation (
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,company_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 policy_id uuid NOT NULL,competence date NOT NULL CHECK(EXTRACT(DAY FROM competence)=1),cnpj text NOT NULL,
 gross_minor bigint NOT NULL CHECK(gross_minor BETWEEN 0 AND 100000000000),
 tax_minor bigint NOT NULL CHECK(tax_minor BETWEEN 0 AND 100000000000),
 refund_minor bigint NOT NULL CHECK(refund_minor BETWEEN 0 AND 100000000000),
 discount_minor bigint NOT NULL CHECK(discount_minor BETWEEN 0 AND 100000000000),
 deductions_disjoint boolean NOT NULL CHECK(deductions_disjoint),
 net_minor bigint NOT NULL CHECK(net_minor>=0),rate_bps integer NOT NULL CHECK(rate_bps IN(0,25,75,125,175)),
 variable_minor bigint NOT NULL CHECK(variable_minor>=0),monthly_fee_minor bigint NOT NULL CHECK(monthly_fee_minor BETWEEN 0 AND 100000000),setup_fee_minor bigint NOT NULL DEFAULT 0 CHECK(setup_fee_minor=0), fixed_minor bigint,total_minor bigint,known_fixed_minor bigint NOT NULL,quote_units uuid[] NOT NULL,unit_active_counts jsonb NOT NULL,
 policy_version integer NOT NULL,unit_ids uuid[] NOT NULL,unit_count integer NOT NULL CHECK(unit_count BETWEEN 1 AND 10000),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 FOREIGN KEY(tenant_id,company_id,policy_id) REFERENCES saas_commercial_policy(tenant_id,company_id,id),
 UNIQUE(tenant_id,company_id,competence),UNIQUE(tenant_id,cnpj,competence),
 CHECK(cardinality(unit_ids)=unit_count),CHECK(known_fixed_minor=monthly_fee_minor*(unit_count-cardinality(quote_units))),CHECK((cardinality(quote_units)=0 AND fixed_minor=known_fixed_minor AND total_minor=fixed_minor+variable_minor) OR (cardinality(quote_units)>0 AND fixed_minor IS NULL AND total_minor IS NULL))
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['saas_commercial_policy','saas_commercial_acceptance','saas_commercial_calculation'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY saas_company_read ON %I FOR SELECT TO athlyon_app USING(tenant_id=ctx_tenant() AND company_id IN(SELECT s.company_id FROM saas_company_scope() s))',t);
 EXECUTE format('CREATE POLICY saas_company_insert ON %I FOR INSERT TO athlyon_app WITH CHECK(tenant_id=ctx_tenant() AND unit_id=ctx_unit() AND company_id IN(SELECT s.company_id FROM saas_company_scope() s))',t);
 EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);EXECUTE format('GRANT SELECT ON %I TO athlyon_app',t);
 END LOOP;END $$;
GRANT INSERT(tenant_id,unit_id,company_id,id,effective_from,monthly_fee_minor,active_limit) ON saas_commercial_policy TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,company_id,id,policy_id,acceptance_ref,clause_hash) ON saas_commercial_acceptance TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,company_id,id,policy_id,competence,gross_minor,tax_minor,refund_minor,discount_minor,deductions_disjoint,unit_active_counts) ON saas_commercial_calculation TO athlyon_app;
CREATE FUNCTION saas_policy_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 SELECT coalesce(max(version),0)+1 INTO NEW.version FROM saas_commercial_policy p WHERE p.tenant_id=NEW.tenant_id AND p.company_id=NEW.company_id;
 NEW.clause_text:='EXEMPLO SINTÉTICO SEM VALIDADE COMERCIAL, versão '||NEW.version||'. Simulação com valor mensal configurável em centavos: '||NEW.monthly_fee_minor||'; limite de alunos ativos por unidade: '||NEW.active_limit||'. Acima do limite, cotação não calculada. Taxa de implantação de exemplo: zero. Faixas ilustrativas, em centavos de bruto mensal: até 1000000 inclusive, 0 bps; acima de 1000000 e abaixo de 2000000, 25 bps; de 2000000 a menos de 3000000, 75 bps; de 3000000 a 4000000 inclusive, 125 bps; acima de 4000000, 175 bps. Uma alíquota ilustrativa sobre o líquido integral após deduções não sobrepostas, piso zero. Nenhum preço, oferta, assinatura ou cobrança real.';
 NEW.clause_hash:=encode(sha256(convert_to(NEW.clause_text,'UTF8')),'hex');
 RETURN NEW;
END $$;
CREATE TRIGGER saas_policy_version BEFORE INSERT ON saas_commercial_policy FOR EACH ROW EXECUTE FUNCTION saas_policy_guard();
CREATE FUNCTION saas_acceptance_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE p saas_commercial_policy%ROWTYPE;
BEGIN
 SELECT * INTO p FROM saas_commercial_policy WHERE tenant_id=NEW.tenant_id AND company_id=NEW.company_id AND id=NEW.policy_id;
 IF p.id IS NULL OR p.clause_hash IS DISTINCT FROM NEW.clause_hash THEN RAISE EXCEPTION 'Commercial clause mismatch' USING ERRCODE='23514'; END IF;
 NEW.policy_version:=p.version;NEW.representative_id:=ctx_actor();RETURN NEW;
END $$;
CREATE TRIGGER saas_acceptance_actor BEFORE INSERT ON saas_commercial_acceptance FOR EACH ROW EXECUTE FUNCTION saas_acceptance_guard();
CREATE FUNCTION saas_calculation_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE eligible saas_commercial_policy%ROWTYPE;company_scope record;
BEGIN
 SELECT * INTO company_scope FROM saas_company_scope();
 IF company_scope.company_id IS DISTINCT FROM NEW.company_id OR NEW.deductions_disjoint IS DISTINCT FROM true THEN RAISE EXCEPTION 'Invalid commercial scope' USING ERRCODE='23514'; END IF;
 SELECT p.* INTO eligible FROM saas_commercial_policy p JOIN saas_commercial_acceptance a ON a.tenant_id=p.tenant_id AND a.company_id=p.company_id AND a.policy_id=p.id
 WHERE p.tenant_id=NEW.tenant_id AND p.company_id=NEW.company_id AND p.effective_from<=NEW.competence ORDER BY p.effective_from DESC,p.version DESC LIMIT 1;
 IF eligible.id IS DISTINCT FROM NEW.policy_id THEN RAISE EXCEPTION 'Policy not applicable' USING ERRCODE='23514'; END IF;
 NEW.cnpj:=company_scope.cnpj;NEW.unit_ids:=company_scope.unit_ids;NEW.unit_count:=cardinality(NEW.unit_ids);
 NEW.policy_version:=eligible.version;NEW.monthly_fee_minor:=eligible.monthly_fee_minor;NEW.setup_fee_minor:=eligible.setup_fee_minor;
 NEW.net_minor:=greatest(0,NEW.gross_minor-NEW.tax_minor-NEW.refund_minor-NEW.discount_minor);
 NEW.rate_bps:=CASE WHEN NEW.gross_minor<=1000000 THEN 0 WHEN NEW.gross_minor<2000000 THEN 25 WHEN NEW.gross_minor<3000000 THEN 75 WHEN NEW.gross_minor<=4000000 THEN 125 ELSE 175 END;
 NEW.variable_minor:=floor((NEW.net_minor::numeric*NEW.rate_bps+5000)/10000);
 IF jsonb_typeof(NEW.unit_active_counts) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.unit_active_counts)<>NEW.unit_count THEN RAISE EXCEPTION 'Unit counts incomplete' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.unit_active_counts) e WHERE jsonb_typeof(e) IS DISTINCT FROM 'object' OR jsonb_typeof(e->'activeStudents') IS DISTINCT FROM 'number' OR (e->>'activeStudents') !~ '^[0-9]+$' OR (e->>'activeStudents')::numeric>1000000 OR (e->>'unitId') IS NULL OR NOT ((e->>'unitId')::uuid=ANY(NEW.unit_ids))) OR (SELECT count(DISTINCT (e->>'unitId')::uuid) FROM jsonb_array_elements(NEW.unit_active_counts)e)<>NEW.unit_count THEN RAISE EXCEPTION 'Invalid unit counts' USING ERRCODE='23514'; END IF;
 SELECT coalesce(array_agg((e->>'unitId')::uuid ORDER BY (e->>'unitId')::uuid),ARRAY[]::uuid[]) INTO NEW.quote_units FROM jsonb_array_elements(NEW.unit_active_counts)e WHERE (e->>'activeStudents')::numeric>eligible.active_limit;
 NEW.known_fixed_minor:=NEW.monthly_fee_minor*(NEW.unit_count-cardinality(NEW.quote_units));
 IF cardinality(NEW.quote_units)=0 THEN NEW.fixed_minor:=NEW.known_fixed_minor;NEW.total_minor:=NEW.fixed_minor+NEW.variable_minor; ELSE NEW.fixed_minor:=NULL;NEW.total_minor:=NULL; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_calculation_amounts BEFORE INSERT ON saas_commercial_calculation FOR EACH ROW EXECUTE FUNCTION saas_calculation_guard();
REVOKE ALL ON FUNCTION saas_policy_guard(),saas_acceptance_guard(),saas_calculation_guard() FROM PUBLIC;
CREATE TRIGGER audit_saas_commercial_policy AFTER INSERT ON saas_commercial_policy FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_saas_commercial_acceptance AFTER INSERT ON saas_commercial_acceptance FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_saas_commercial_calculation AFTER INSERT ON saas_commercial_calculation FOR EACH ROW EXECUTE FUNCTION audit_write();

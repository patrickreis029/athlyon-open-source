-- Synthetic ROPA. Immutable revisions/reviews; no retention job or deletion.
SET search_path=athlyon,pg_catalog;
CREATE TABLE governance_operation(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,
 reference text NOT NULL CHECK(reference ~ '^DEMO-[A-Z0-9_-]{1,60}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,reference),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE TABLE governance_revision(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,operation_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 500),
 purpose text NOT NULL CHECK(purpose IN('registration','billing','access','training','marketing','employment','support','security','partner_checkin','analytics')),
 category text NOT NULL CHECK(category IN('identity','contact','financial','access_history','health','biometric','minor','employment','technical','behavioral')),
 subject_kind text NOT NULL CHECK(subject_kind IN('student','lead','employee','guardian','minor','visitor')),
 agent_role text NOT NULL CHECK(agent_role IN('controller','operator','unresolved')),
 source_kind text NOT NULL CHECK(source_kind IN('subject','controller','partner','internal','unresolved')),
 sharing text NOT NULL CHECK(sharing IN('none_declared','processor','partner','authority','unresolved')),
 transfer text NOT NULL CHECK(transfer IN('domestic','international_proposed','unresolved')),
 safeguard text NOT NULL CHECK(safeguard IN('access_restricted','encrypted_and_restricted_proposed','unresolved')),
 basis text NOT NULL CHECK(basis IN('unresolved','consent','contract','legal_obligation','regular_rights','legitimate_interest','credit_protection','life_protection','sensitive_consent','sensitive_legal_obligation','sensitive_regular_rights','sensitive_life_protection','sensitive_fraud_prevention')),
 retention_days integer CHECK(retention_days BETWEEN 1 AND 36525),
 retention_start text NOT NULL CHECK(retention_start IN('unresolved','collection','contract_end','purpose_end','last_activity','incident_close')),
 intended_disposition text NOT NULL CHECK(intended_disposition IN('unresolved','manual_delete_review','manual_anonymize_review','manual_preserve_review')),
 hold boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL DEFAULT ctx_actor(),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,operation_id,id), UNIQUE(tenant_id,unit_id,operation_id,revision),
 FOREIGN KEY(tenant_id,unit_id,operation_id) REFERENCES governance_operation(tenant_id,unit_id,id),
 CHECK((retention_days IS NULL)=(retention_start='unresolved')),
 CHECK((category NOT IN('health','biometric') OR basis='unresolved' OR basis LIKE 'sensitive_%') AND (category IN('health','biometric') OR basis NOT LIKE 'sensitive_%'))
);
CREATE TABLE governance_review(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,operation_id uuid NOT NULL,revision_id uuid NOT NULL,
 decision text NOT NULL CHECK(decision IN('recorded_fixture','changes_requested')),
 evidence_ref text NOT NULL CHECK(evidence_ref ~ '^DEMO-[A-Z0-9_-]{1,60}$'),
 reason text NOT NULL CHECK(reason IN('proposal_reviewed','insufficient_information','risk_requires_assessment','retention_requires_review','basis_requires_review')),
 reviewed_by uuid NOT NULL DEFAULT ctx_actor(),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,operation_id,revision_id),
 FOREIGN KEY(tenant_id,unit_id,operation_id,revision_id) REFERENCES governance_revision(tenant_id,unit_id,operation_id,id),
 CHECK((decision='recorded_fixture')=(reason='proposal_reviewed'))
);
DO $$DECLARE tbl text;BEGIN
 FOREACH tbl IN ARRAY ARRAY['governance_operation','governance_revision','governance_review'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('CREATE POLICY governance_owner_scope ON %I FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,''identity.link'')) WITH CHECK(can_unit(tenant_id,unit_id,''identity.link''))',tbl);
 EXECUTE format('GRANT SELECT ON %I TO athlyon_app',tbl);
 EXECUTE format('CREATE TRIGGER audit_governance AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION audit_write()',tbl);
 END LOOP;
END $$;
GRANT INSERT(tenant_id,unit_id,id,reference) ON governance_operation TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,operation_id,revision,purpose,category,subject_kind,agent_role,source_kind,sharing,transfer,safeguard,basis,retention_days,retention_start,intended_disposition,hold) ON governance_revision TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,operation_id,revision_id,decision,evidence_ref,reason) ON governance_review TO athlyon_app;
CREATE FUNCTION governance_revision_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE latest integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text||NEW.operation_id::text,0));
 SELECT coalesce(max(revision),0) INTO latest FROM governance_revision WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND operation_id=NEW.operation_id;
 IF NEW.revision<>latest+1 THEN RAISE EXCEPTION 'Revision sequence invalid' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION governance_review_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE r governance_revision;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text||NEW.operation_id::text,0));
 SELECT * INTO STRICT r FROM governance_revision WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND operation_id=NEW.operation_id ORDER BY revision DESC LIMIT 1;
 IF r.id<>NEW.revision_id THEN RAISE EXCEPTION 'Review must target latest revision' USING ERRCODE='23514'; END IF;
 IF NEW.decision='recorded_fixture' AND (r.basis='unresolved' OR r.agent_role='unresolved' OR r.source_kind='unresolved' OR r.sharing='unresolved' OR r.transfer='unresolved' OR r.safeguard='unresolved' OR r.retention_days IS NULL OR r.intended_disposition='unresolved') THEN
 RAISE EXCEPTION 'Incomplete proposal' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER governance_revision_guard BEFORE INSERT ON governance_revision FOR EACH ROW EXECUTE FUNCTION governance_revision_guard();
CREATE TRIGGER governance_review_guard BEFORE INSERT ON governance_review FOR EACH ROW EXECUTE FUNCTION governance_review_guard();
REVOKE ALL ON FUNCTION governance_revision_guard(),governance_review_guard() FROM PUBLIC;

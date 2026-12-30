-- Synthetic incident governance, no external notifications and no personal data.
-- Preserve evidence refs and decisions, not actual incident payloads/secrets.
SET search_path=athlyon,pg_catalog;
CREATE TABLE incident_case(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,
 case_ref text NOT NULL CHECK(case_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 agent_role text NOT NULL CHECK(agent_role IN('controller','operator')),
 incident_kind text NOT NULL CHECK(incident_kind IN('confidentiality','integrity','availability','other')),
 detected_at timestamptz NOT NULL,controller_aware_at timestamptz,
 affected_data text NOT NULL DEFAULT 'unknown' CHECK(affected_data IN('unknown','yes','no')),
 severity text NOT NULL DEFAULT 'unclassified' CHECK(severity IN('unclassified','low','medium','high','critical')),
 significant_impact text NOT NULL DEFAULT 'unknown' CHECK(significant_impact IN('unknown','yes','no')),
 categories text[] NOT NULL DEFAULT ARRAY[]::text[] CHECK(categories <@ ARRAY['sensitive','children_adolescents_elderly','financial','authentication','legal_secrecy','large_scale','other']::text[] AND array_position(categories,NULL) IS NULL),
 affected_count integer CHECK(affected_count BETWEEN 0 AND 100000000),
 small_agent_status text NOT NULL DEFAULT 'unverified' CHECK(small_agent_status IN('unverified','confirmed_fixture','not_applicable')),
 totalpass_status text NOT NULL DEFAULT 'unverified' CHECK(totalpass_status IN('unverified','applicable_fixture','not_applicable')),
 totalpass_aware_at timestamptz,
 state text NOT NULL DEFAULT 'reported' CHECK(state IN('reported','triage','contained','closed')),
 triaged_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,case_ref),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 CHECK(controller_aware_at IS NULL OR controller_aware_at>=detected_at),
 CHECK(totalpass_aware_at IS NULL OR totalpass_aware_at>=detected_at),
 CHECK(totalpass_status<>'applicable_fixture' OR totalpass_aware_at IS NOT NULL),
 CHECK(affected_data<>'yes' OR agent_role<>'controller' OR controller_aware_at IS NOT NULL),
 CHECK(affected_data<>'no' OR (affected_count IS NULL OR affected_count=0))
);
CREATE TABLE incident_evidence(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,case_id uuid NOT NULL,
 evidence_ref text NOT NULL CHECK(evidence_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 evidence_kind text NOT NULL CHECK(evidence_kind IN('assessment','mitigation','decision','notification_record','closure_review')),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,unit_id,case_id,id),UNIQUE(tenant_id,unit_id,case_id,evidence_ref),
 FOREIGN KEY(tenant_id,unit_id,case_id) REFERENCES incident_case(tenant_id,unit_id,id)
);
CREATE TABLE incident_review(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,case_id uuid NOT NULL,evidence_id uuid NOT NULL,
 review_type text NOT NULL CHECK(review_type IN('risk','anpd','subjects','controller','totalpass')),
 decision text NOT NULL,
 reason_code text NOT NULL CHECK(reason_code IN('criteria_met','risk_not_relevant','no_personal_data','operator_role','controller_role','contract_applies','contract_not_applicable','human_review')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,case_id,id),
 FOREIGN KEY(tenant_id,unit_id,case_id,evidence_id) REFERENCES incident_evidence(tenant_id,unit_id,case_id,id),
 CHECK((review_type='risk' AND decision IN('relevant','not_relevant')) OR(review_type<>'risk' AND decision IN('required','not_required')))
);
CREATE INDEX incident_review_history ON incident_review(tenant_id,unit_id,case_id,review_type,created_at);
CREATE TABLE incident_notice_fixture(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,case_id uuid NOT NULL,evidence_id uuid NOT NULL,review_id uuid NOT NULL,
 destination text NOT NULL CHECK(destination IN('anpd','subjects','controller','totalpass','anpd_complement','subjects_declaration')),
 simulated_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,case_id,destination,review_id),
 FOREIGN KEY(tenant_id,unit_id,case_id,evidence_id) REFERENCES incident_evidence(tenant_id,unit_id,case_id,id),
 FOREIGN KEY(tenant_id,unit_id,case_id,review_id) REFERENCES incident_review(tenant_id,unit_id,case_id,id)
);
CREATE INDEX incident_evidence_case ON incident_evidence(tenant_id,unit_id,case_id);
DO $$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['incident_case','incident_evidence','incident_review','incident_notice_fixture'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
 EXECUTE format('CREATE POLICY incident_owner_scope ON %I FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,''identity.link'')) WITH CHECK(can_unit(tenant_id,unit_id,''identity.link''))',tbl);
 EXECUTE format('GRANT SELECT ON %I TO athlyon_app',tbl);
 EXECUTE format('CREATE TRIGGER audit_incident AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION audit_write()',tbl);
 END LOOP;
END $$;
GRANT INSERT(tenant_id,unit_id,id,case_ref,agent_role,incident_kind,detected_at),UPDATE(controller_aware_at,affected_data,severity,significant_impact,categories,affected_count,small_agent_status,totalpass_status,totalpass_aware_at,state) ON incident_case TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,case_id,evidence_ref,evidence_kind) ON incident_evidence TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,case_id,evidence_id,review_type,decision,reason_code) ON incident_review TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,case_id,evidence_id,review_id,destination,simulated_at) ON incident_notice_fixture TO athlyon_app;

CREATE FUNCTION incident_case_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE r record;dest text;
BEGIN
 IF NEW.detected_at>now() THEN RAISE EXCEPTION 'Future awareness not permitted' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN RETURN NEW; END IF;
 IF OLD.state='closed' THEN RAISE EXCEPTION 'Incident case closed' USING ERRCODE='23514'; END IF;
 IF (OLD.controller_aware_at IS NOT NULL AND NEW.controller_aware_at IS DISTINCT FROM OLD.controller_aware_at)
 OR (OLD.totalpass_aware_at IS NOT NULL AND NEW.totalpass_aware_at IS DISTINCT FROM OLD.totalpass_aware_at)
 OR NEW.controller_aware_at>now() OR NEW.totalpass_aware_at>now() THEN RAISE EXCEPTION 'Awareness timestamp immutable and not future' USING ERRCODE='23514'; END IF;
 IF NEW.state=OLD.state THEN
 IF OLD.state NOT IN('triage','contained') THEN RAISE EXCEPTION 'Triage fields locked' USING ERRCODE='23514'; END IF;
 NEW.triaged_at:=clock_timestamp(); RETURN NEW;
 END IF;
 IF NOT ((OLD.state='reported' AND NEW.state='triage') OR(OLD.state='triage' AND NEW.state='contained') OR(OLD.state='contained' AND NEW.state='closed')) THEN RAISE EXCEPTION 'Invalid incident transition' USING ERRCODE='23514'; END IF;
 IF NEW.state='triage' THEN NEW.triaged_at:=clock_timestamp(); END IF;
 IF NEW.state='contained' AND NOT EXISTS(SELECT 1 FROM incident_evidence e WHERE e.tenant_id=NEW.tenant_id AND e.unit_id=NEW.unit_id AND e.case_id=NEW.id AND e.evidence_kind='mitigation') THEN RAISE EXCEPTION 'Mitigation evidence required' USING ERRCODE='23514'; END IF;
 IF NEW.state='closed' THEN
 IF NEW.affected_data='unknown' OR NEW.significant_impact='unknown' OR NEW.severity='unclassified' OR NEW.totalpass_status='unverified' OR
 NOT EXISTS(SELECT 1 FROM incident_review x WHERE x.tenant_id=NEW.tenant_id AND x.unit_id=NEW.unit_id AND x.case_id=NEW.id AND x.review_type='risk' AND x.created_at>=NEW.triaged_at) OR
 NOT EXISTS(SELECT 1 FROM incident_evidence x WHERE x.tenant_id=NEW.tenant_id AND x.unit_id=NEW.unit_id AND x.case_id=NEW.id AND x.evidence_kind='closure_review')
 THEN RAISE EXCEPTION 'Triage and closure evidence required' USING ERRCODE='23514'; END IF;
 FOREACH dest IN ARRAY ARRAY['anpd','subjects','controller','totalpass'] LOOP
 SELECT * INTO r FROM incident_review x WHERE x.tenant_id=NEW.tenant_id AND x.unit_id=NEW.unit_id AND x.case_id=NEW.id AND x.review_type=dest ORDER BY created_at DESC,id DESC LIMIT 1;
 IF NOT FOUND OR r.created_at<NEW.triaged_at OR(r.decision='required' AND NOT EXISTS(SELECT 1 FROM incident_notice_fixture n WHERE n.tenant_id=NEW.tenant_id AND n.unit_id=NEW.unit_id AND n.case_id=NEW.id AND n.review_id=r.id AND n.destination=dest)) THEN
 RAISE EXCEPTION 'Human notification decisions and fixture evidence required' USING ERRCODE='23514'; END IF;
 END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER incident_case_guard BEFORE INSERT OR UPDATE ON incident_case FOR EACH ROW EXECUTE FUNCTION incident_case_guard();
CREATE FUNCTION incident_evidence_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM incident_case c WHERE c.tenant_id=NEW.tenant_id AND c.unit_id=NEW.unit_id AND c.id=NEW.case_id AND c.state<>'closed') THEN RAISE EXCEPTION 'Case unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER incident_evidence_guard BEFORE INSERT ON incident_evidence FOR EACH ROW EXECUTE FUNCTION incident_evidence_guard();
CREATE FUNCTION incident_review_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM incident_case c WHERE c.tenant_id=NEW.tenant_id AND c.unit_id=NEW.unit_id AND c.id=NEW.case_id AND c.state IN('triage','contained')) OR
 NOT EXISTS(SELECT 1 FROM incident_evidence e WHERE e.tenant_id=NEW.tenant_id AND e.unit_id=NEW.unit_id AND e.case_id=NEW.case_id AND e.id=NEW.evidence_id AND e.evidence_kind IN('assessment','decision'))
 THEN RAISE EXCEPTION 'Open triage and human review evidence required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER incident_review_guard BEFORE INSERT ON incident_review FOR EACH ROW EXECUTE FUNCTION incident_review_guard();
CREATE FUNCTION incident_notice_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE latest incident_review;typ text;detected timestamptz;triaged timestamptz;
BEGIN
 SELECT detected_at,triaged_at INTO STRICT detected,triaged FROM incident_case c WHERE c.tenant_id=NEW.tenant_id AND c.unit_id=NEW.unit_id AND c.id=NEW.case_id AND c.state IN('triage','contained');
 IF NEW.simulated_at<detected OR NEW.simulated_at>now() THEN RAISE EXCEPTION 'Invalid fixture notice timestamp' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM incident_evidence e WHERE e.tenant_id=NEW.tenant_id AND e.unit_id=NEW.unit_id AND e.case_id=NEW.case_id AND e.id=NEW.evidence_id AND e.evidence_kind='notification_record') THEN RAISE EXCEPTION 'Fixture notice evidence required' USING ERRCODE='23514'; END IF;
 typ:=CASE NEW.destination WHEN 'anpd_complement' THEN 'anpd' WHEN 'subjects_declaration' THEN 'subjects' ELSE NEW.destination END;
 SELECT * INTO STRICT latest FROM incident_review r WHERE r.tenant_id=NEW.tenant_id AND r.unit_id=NEW.unit_id AND r.case_id=NEW.case_id AND r.review_type=typ ORDER BY created_at DESC,id DESC LIMIT 1;
 IF latest.id<>NEW.review_id OR latest.decision<>'required' OR latest.created_at<triaged THEN RAISE EXCEPTION 'Current human required decision needed' USING ERRCODE='23514'; END IF;
 IF NEW.destination IN('anpd_complement','subjects_declaration') AND NOT EXISTS(
 SELECT 1 FROM incident_notice_fixture n WHERE n.tenant_id=NEW.tenant_id AND n.unit_id=NEW.unit_id AND n.case_id=NEW.case_id AND n.review_id=latest.id AND n.destination=typ AND n.simulated_at<=NEW.simulated_at
 ) THEN RAISE EXCEPTION 'Initial fixture notice required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER incident_notice_guard BEFORE INSERT ON incident_notice_fixture FOR EACH ROW EXECUTE FUNCTION incident_notice_guard();
REVOKE ALL ON FUNCTION incident_case_guard(),incident_evidence_guard(),incident_review_guard(),incident_notice_guard() FROM PUBLIC;

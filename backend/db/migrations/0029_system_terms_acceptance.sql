-- Separate Athlyon system terms, local fixture only. No real legal contract,
-- signature or LGPD consent. A new academy snapshot requires a distinct
-- system acceptance; historical records are never rewritten.
SET search_path=athlyon,pg_catalog;
CREATE TABLE athlyon_system_term_version(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),version integer NOT NULL UNIQUE CHECK(version>0),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 150),
 terms_text text NOT NULL CHECK(length(trim(terms_text)) BETWEEN 1 AND 4000),
 document_hash text NOT NULL CHECK(document_hash ~ '^[a-f0-9]{64}$'),created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Original demonstration text. Future legal wording needs separate approval
-- and a new immutable version, not retroactive replacement.
WITH t AS (SELECT 1 AS version,'Termos Athlyon — demonstração'::text AS title,
 'Exemplo sem validade jurídica. O ambiente Athlyon apresentado é exclusivamente demonstrativo: use somente informações fictícias. Não insira documentos reais, credenciais ou dados de pagamento. A plataforma de demonstração não realiza cobranças reais, não autoriza acesso físico e não substitui o atendimento da academia. As regras comerciais da academia são apresentadas em documento separado. A confirmação deste exemplo registra somente o aceite simulado desta versão. O tratamento de dados pessoais e eventuais consentimentos específicos exigem avisos e fluxos próprios, não estão incluídos neste aceite.'::text AS terms_text)
INSERT INTO athlyon_system_term_version(version,title,terms_text,document_hash)
SELECT version,title,terms_text,encode(sha256(convert_to(jsonb_build_object('version',version,'title',title,'text',terms_text)::text,'UTF8')),'hex') FROM t;
CREATE TABLE enrollment_system_term(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 enrollment_id uuid NOT NULL,student_id uuid NOT NULL,system_term_id uuid NOT NULL REFERENCES athlyon_system_term_version(id),
 document jsonb NOT NULL CHECK(jsonb_typeof(document)='object'),document_hash text NOT NULL CHECK(document_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,enrollment_id),UNIQUE(tenant_id,unit_id,enrollment_id,student_id),
 FOREIGN KEY(tenant_id,unit_id,enrollment_id) REFERENCES enrollment_contract_term(tenant_id,unit_id,enrollment_id),
 FOREIGN KEY(tenant_id,student_id) REFERENCES student(tenant_id,id)
);
CREATE TABLE system_term_acceptance(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 enrollment_id uuid NOT NULL,student_id uuid NOT NULL,system_term_version integer NOT NULL CHECK(system_term_version>0),
 acceptance_ref text NOT NULL CHECK(acceptance_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 academy_rubric_ref text NOT NULL CHECK(academy_rubric_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 system_rubric_ref text NOT NULL CHECK(system_rubric_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 signature_ref text NOT NULL CHECK(signature_ref ~ '^DEMO-[A-Z0-9_-]{1,80}$'),
 academy_document_hash text NOT NULL CHECK(academy_document_hash ~ '^[a-f0-9]{64}$'),
 document_hash text NOT NULL CHECK(document_hash ~ '^[a-f0-9]{64}$'),actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,enrollment_id),UNIQUE(tenant_id,unit_id,acceptance_ref),UNIQUE(tenant_id,unit_id,academy_rubric_ref),
 UNIQUE(tenant_id,unit_id,system_rubric_ref),UNIQUE(tenant_id,unit_id,signature_ref),
 CHECK(acceptance_ref<>academy_rubric_ref AND acceptance_ref<>system_rubric_ref AND acceptance_ref<>signature_ref
  AND academy_rubric_ref<>system_rubric_ref AND academy_rubric_ref<>signature_ref AND system_rubric_ref<>signature_ref),
 FOREIGN KEY(tenant_id,unit_id,enrollment_id,student_id) REFERENCES enrollment_system_term(tenant_id,unit_id,enrollment_id,student_id)
);
ALTER TABLE athlyon_system_term_version ENABLE ROW LEVEL SECURITY;ALTER TABLE athlyon_system_term_version FORCE ROW LEVEL SECURITY;
ALTER TABLE enrollment_system_term ENABLE ROW LEVEL SECURITY;ALTER TABLE enrollment_system_term FORCE ROW LEVEL SECURITY;
ALTER TABLE system_term_acceptance ENABLE ROW LEVEL SECURITY;ALTER TABLE system_term_acceptance FORCE ROW LEVEL SECURITY;
-- The catalog is global and contains no organization or person information.
CREATE POLICY system_terms_catalog_read ON athlyon_system_term_version FOR SELECT TO athlyon_app,athlyon_domain USING(true);
CREATE POLICY system_snapshot_read ON enrollment_system_term FOR SELECT TO athlyon_app,athlyon_domain USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY system_acceptance_read ON system_term_acceptance FOR SELECT TO athlyon_app,athlyon_domain USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY system_acceptance_insert ON system_term_acceptance FOR INSERT TO athlyon_app,athlyon_domain WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
CREATE ROLE athlyon_system_snapshot_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_system_snapshot_writer;
GRANT EXECUTE ON FUNCTION ctx_tenant(),ctx_unit() TO athlyon_system_snapshot_writer;
CREATE POLICY system_snapshot_writer_catalog_read ON athlyon_system_term_version FOR SELECT TO athlyon_system_snapshot_writer USING(true);
CREATE POLICY system_snapshot_writer_academy_read ON enrollment_contract_term FOR SELECT TO athlyon_system_snapshot_writer USING(tenant_id=ctx_tenant() AND unit_id=ctx_unit());
CREATE POLICY system_snapshot_writer_insert ON enrollment_system_term FOR INSERT TO athlyon_system_snapshot_writer WITH CHECK(tenant_id=ctx_tenant() AND unit_id=ctx_unit());
REVOKE ALL ON athlyon_system_term_version,enrollment_system_term,system_term_acceptance FROM PUBLIC;
GRANT SELECT ON athlyon_system_term_version,enrollment_system_term,system_term_acceptance TO athlyon_app,athlyon_domain;
GRANT SELECT ON athlyon_system_term_version,enrollment_contract_term TO athlyon_system_snapshot_writer;
GRANT INSERT ON enrollment_system_term TO athlyon_system_snapshot_writer;
GRANT INSERT(tenant_id,unit_id,enrollment_id,student_id,system_term_version,acceptance_ref,academy_rubric_ref,system_rubric_ref,signature_ref,academy_document_hash,document_hash) ON system_term_acceptance TO athlyon_app,athlyon_domain;
CREATE FUNCTION capture_enrollment_system_terms() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,athlyon AS $$
DECLARE t athlyon_system_term_version; academy_hash text; d jsonb;
BEGIN
 SELECT document_hash INTO academy_hash FROM enrollment_contract_term WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND enrollment_id=NEW.id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 SELECT * INTO STRICT t FROM athlyon_system_term_version ORDER BY version DESC LIMIT 1;
 d:=jsonb_build_object('schemaVersion',1,'synthetic',true,'enrollmentId',NEW.id,'unitId',NEW.unit_id,'studentId',NEW.student_id,'systemTermId',t.id,'systemVersion',t.version,'title',t.title,'text',t.terms_text,'termsHash',t.document_hash,'academyDocumentHash',academy_hash);
 INSERT INTO enrollment_system_term(tenant_id,unit_id,enrollment_id,student_id,system_term_id,document,document_hash)
 VALUES(NEW.tenant_id,NEW.unit_id,NEW.id,NEW.student_id,t.id,d,encode(sha256(convert_to(d::text,'UTF8')),'hex'));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION capture_enrollment_system_terms() FROM PUBLIC;
ALTER FUNCTION capture_enrollment_system_terms() OWNER TO athlyon_system_snapshot_writer;
-- PostgreSQL orders triggers of the same kind alphabetically; the academy
-- snapshot (snapshot_enrollment_contract) must precede this trigger.
CREATE TRIGGER zz_snapshot_enrollment_system_terms AFTER INSERT ON enrollment FOR EACH ROW EXECUTE FUNCTION capture_enrollment_system_terms();
CREATE FUNCTION system_term_acceptance_check() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE actual text; expected_version int; expected_student uuid; current_state text; academy_hash text; academy_ref text; academy_actor uuid;
BEGIN
 IF NOT can_unit(NEW.tenant_id,NEW.unit_id,'identity.link') OR NEW.actor_id<>ctx_actor() THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 SELECT d.document_hash,d.student_id,t.version,d.document->>'academyDocumentHash' INTO STRICT actual,expected_student,expected_version,academy_hash FROM enrollment_system_term d JOIN athlyon_system_term_version t ON t.id=d.system_term_id WHERE d.tenant_id=NEW.tenant_id AND d.unit_id=NEW.unit_id AND d.enrollment_id=NEW.enrollment_id;
 SELECT status INTO STRICT current_state FROM enrollment WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.enrollment_id;
 IF NEW.document_hash<>actual OR NEW.student_id<>expected_student OR NEW.system_term_version<>expected_version OR current_state<>'pending_contract' THEN RAISE EXCEPTION 'System acceptance requires pending matching snapshot' USING ERRCODE='23514'; END IF;
 -- Verify the separately recorded academy acceptance before system,
 -- both page rubrics and the final fixture signature.
 SELECT a.acceptance_ref,a.actor_id INTO STRICT academy_ref,academy_actor FROM contract_term_acceptance a
 WHERE a.tenant_id=NEW.tenant_id AND a.unit_id=NEW.unit_id AND a.enrollment_id=NEW.enrollment_id AND a.document_hash=academy_hash;
 IF NEW.academy_document_hash<>academy_hash OR NEW.actor_id<>academy_actor OR
 academy_ref IN(NEW.acceptance_ref,NEW.academy_rubric_ref,NEW.system_rubric_ref,NEW.signature_ref)
 THEN RAISE EXCEPTION 'Separate matching page and signature receipts required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION system_term_acceptance_check() FROM PUBLIC;
CREATE TRIGGER system_term_acceptance_check BEFORE INSERT ON system_term_acceptance FOR EACH ROW EXECUTE FUNCTION system_term_acceptance_check();
CREATE FUNCTION contract_system_terms_sign_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE d enrollment_system_term; term_version int;
BEGIN
 IF NEW.status='signed' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'signed') THEN
  SELECT * INTO d FROM enrollment_system_term WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND enrollment_id=NEW.enrollment_id;
  IF FOUND THEN
   SELECT version INTO STRICT term_version FROM athlyon_system_term_version WHERE id=d.system_term_id;
   IF NOT EXISTS(
    SELECT 1 FROM system_term_acceptance a JOIN contract_term_acceptance b ON (b.tenant_id,b.unit_id,b.enrollment_id)=(a.tenant_id,a.unit_id,a.enrollment_id)
    WHERE a.tenant_id=NEW.tenant_id AND a.unit_id=NEW.unit_id AND a.enrollment_id=NEW.enrollment_id
    AND a.student_id=d.student_id AND a.system_term_version=term_version AND a.document_hash=d.document_hash
    AND a.actor_id=ctx_actor() AND b.actor_id=a.actor_id AND b.acceptance_ref=NEW.acceptance_ref
    AND a.academy_document_hash=b.document_hash AND a.academy_document_hash=d.document->>'academyDocumentHash'
    AND b.acceptance_ref NOT IN(a.acceptance_ref,a.academy_rubric_ref,a.system_rubric_ref,a.signature_ref)
   ) THEN RAISE EXCEPTION 'Distinct matching academy and system acceptance receipts required' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION contract_system_terms_sign_guard() FROM PUBLIC;
CREATE TRIGGER contract_system_terms_sign_guard BEFORE INSERT OR UPDATE ON contract FOR EACH ROW EXECUTE FUNCTION contract_system_terms_sign_guard();
CREATE TRIGGER audit_enrollment_system_term AFTER INSERT ON enrollment_system_term FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_system_term_acceptance AFTER INSERT ON system_term_acceptance FOR EACH ROW EXECUTE FUNCTION audit_write();

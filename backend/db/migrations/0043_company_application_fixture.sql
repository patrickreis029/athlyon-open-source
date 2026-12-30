-- Isolated pre-tenant application submission/review. Fixture-only; no identity,
-- tenant, payment, trial, sending or external registry checks. Real-data
-- retention, deletion and verification need separate approval before use.
SET search_path=athlyon_platform,pg_catalog;
CREATE ROLE athlyon_application_applicant NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon_platform TO athlyon_application_applicant;
GRANT EXECUTE ON FUNCTION ctx_subject() TO athlyon_application_applicant;
CREATE TABLE application_applicant_fixture(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 auth_subject uuid NOT NULL UNIQUE,
 enabled boolean NOT NULL DEFAULT true
);
ALTER TABLE application_applicant_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE application_applicant_fixture FORCE ROW LEVEL SECURITY;
CREATE POLICY application_applicant_self ON application_applicant_fixture FOR SELECT TO athlyon_application_applicant USING(auth_subject=ctx_subject() AND enabled);
GRANT SELECT(id,auth_subject,enabled) ON application_applicant_fixture TO athlyon_application_applicant;

-- CNPJ uses ASCII character value minus 48 (A=17), the original modulo-11
-- weight sequences; final two positions always decimal. The DEMO prefix
-- further confines this staging table to labeled synthetic identifiers.
CREATE FUNCTION application_cnpj_valid(value text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE accum integer; digit integer; index integer; weights integer[];
BEGIN
 IF value !~ '^[A-Z0-9]{12}[0-9]{2}$' OR value ~ '^([0-9])\1{13}$' THEN RETURN false; END IF;
 weights:=ARRAY[5,4,3,2,9,8,7,6,5,4,3,2];
 accum:=0; FOR index IN 1..12 LOOP accum:=accum+(ascii(substr(value,index,1))-48)*weights[index]; END LOOP;
 digit:=CASE WHEN accum%11<2 THEN 0 ELSE 11-accum%11 END;
 IF substr(value,13,1)<>digit::text THEN RETURN false; END IF;
 weights:=ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2];
 accum:=0; FOR index IN 1..13 LOOP accum:=accum+(ascii(substr(value,index,1))-48)*weights[index]; END LOOP;
 digit:=CASE WHEN accum%11<2 THEN 0 ELSE 11-accum%11 END;
 RETURN substr(value,14,1)=digit::text;
END $$;
REVOKE ALL ON FUNCTION application_cnpj_valid(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION application_cnpj_valid(text) TO athlyon_application_applicant;

CREATE TABLE company_application_fixture(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 applicant_id uuid NOT NULL REFERENCES application_applicant_fixture(id),
 request_key uuid NOT NULL, UNIQUE(applicant_id,request_key),
 cnpj text NOT NULL UNIQUE CHECK(cnpj ~ '^DEMO[A-Z0-9]{8}[0-9]{2}$' AND application_cnpj_valid(cnpj)),
 legal_name text NOT NULL CHECK(legal_name ~ '^Empresa Exemplo [A-Za-z0-9_-]{1,50}$'),
 trade_name text NOT NULL CHECK(trade_name ~ '^Academia Exemplo [A-Za-z0-9_-]{1,50}$'),
 address_line text NOT NULL CHECK(address_line ~ '^Endereco Exemplo [A-Za-z0-9_-]{1,70}$'),
 city text NOT NULL CHECK(city ~ '^Cidade Exemplo [A-Za-z0-9_-]{1,40}$'),
 region text NOT NULL CHECK(region IN('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
 postal_code text NOT NULL CHECK(postal_code='00000000'),
 contact_email text NOT NULL CHECK(contact_email ~ '^demo-[a-z0-9_-]{1,50}@example[.]invalid$'),
 representative_name text NOT NULL CHECK(representative_name ~ '^Representante Exemplo [A-Za-z0-9_-]{1,50}$'),
 representative_role text NOT NULL CHECK(representative_role IN ('owner','legal_representative','authorized_manager')),
 declared_units integer NOT NULL CHECK(declared_units BETWEEN 1 AND 1000),
 notice_version text NOT NULL CHECK(notice_version='application-fixture-v1'),
 consent_acknowledged boolean NOT NULL CHECK(consent_acknowledged),
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE company_application_review_fixture(
 application_id uuid PRIMARY KEY REFERENCES company_application_fixture(id),
 reviewer_id uuid NOT NULL REFERENCES admin_principal(id),
 decision text NOT NULL CHECK(decision IN('approved_fixture','rejected_fixture')),
 reason_code text NOT NULL CHECK(reason_code IN('company_checks_fixture_complete','incomplete_fixture','not_eligible_fixture','unable_to_verify_fixture')),
 company_checks_fixture_complete boolean NOT NULL,
 CHECK((decision='approved_fixture' AND reason_code='company_checks_fixture_complete' AND company_checks_fixture_complete)
    OR (decision='rejected_fixture' AND reason_code<>'company_checks_fixture_complete' AND NOT company_checks_fixture_complete)),
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE company_application_fixture ENABLE ROW LEVEL SECURITY;ALTER TABLE company_application_fixture FORCE ROW LEVEL SECURITY;
ALTER TABLE company_application_review_fixture ENABLE ROW LEVEL SECURITY;ALTER TABLE company_application_review_fixture FORCE ROW LEVEL SECURITY;
CREATE POLICY application_own_read ON company_application_fixture FOR SELECT TO athlyon_application_applicant
 USING(EXISTS(SELECT 1 FROM application_applicant_fixture p WHERE p.id=applicant_id AND p.auth_subject=ctx_subject() AND p.enabled));
CREATE POLICY application_own_insert ON company_application_fixture FOR INSERT TO athlyon_application_applicant
 WITH CHECK(EXISTS(SELECT 1 FROM application_applicant_fixture p WHERE p.id=applicant_id AND p.auth_subject=ctx_subject() AND p.enabled));
CREATE POLICY application_admin_read ON company_application_fixture FOR SELECT TO athlyon_platform_admin USING(is_admin());
CREATE POLICY application_review_own_read ON company_application_review_fixture FOR SELECT TO athlyon_application_applicant
 USING(EXISTS(SELECT 1 FROM company_application_fixture a WHERE a.id=application_id));
CREATE POLICY application_review_admin_read ON company_application_review_fixture FOR SELECT TO athlyon_platform_admin USING(is_admin());
CREATE POLICY application_review_admin_insert ON company_application_review_fixture FOR INSERT TO athlyon_platform_admin WITH CHECK(is_admin() AND EXISTS(SELECT 1 FROM admin_principal p WHERE p.id=reviewer_id AND p.auth_subject=ctx_subject() AND p.enabled));
REVOKE ALL ON application_applicant_fixture,company_application_fixture,company_application_review_fixture FROM PUBLIC;
GRANT SELECT ON company_application_fixture TO athlyon_application_applicant,athlyon_platform_admin;
GRANT INSERT(applicant_id,request_key,cnpj,legal_name,trade_name,address_line,city,region,postal_code,contact_email,representative_name,representative_role,declared_units,notice_version,consent_acknowledged) ON company_application_fixture TO athlyon_application_applicant;
-- Applicant never obtains reviewer identity. Reviews are append-once only.
GRANT SELECT(application_id,decision,reason_code,company_checks_fixture_complete,reviewed_at) ON company_application_review_fixture TO athlyon_application_applicant;
GRANT SELECT ON company_application_review_fixture TO athlyon_platform_admin;
GRANT INSERT(application_id,reviewer_id,decision,reason_code,company_checks_fixture_complete) ON company_application_review_fixture TO athlyon_platform_admin;

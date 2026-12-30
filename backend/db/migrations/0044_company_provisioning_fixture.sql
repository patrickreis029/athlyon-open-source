-- Explicit local-only provisioning of immutable approved synthetic applications.
-- No active owner, trial, contract, funds, provider, production identity.
SET search_path=athlyon_platform,pg_catalog;
CREATE ROLE athlyon_company_provisioner NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE athlyon_company_provision_executor NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon_platform,athlyon TO athlyon_company_provisioner;
GRANT USAGE ON SCHEMA athlyon_platform TO athlyon_company_provision_executor;
GRANT EXECUTE ON FUNCTION ctx_subject() TO athlyon_company_provisioner;
GRANT SELECT(id,auth_subject,enabled) ON admin_principal,application_applicant_fixture TO athlyon_company_provisioner;
GRANT SELECT(id,applicant_id,cnpj,legal_name,trade_name,declared_units,representative_role) ON company_application_fixture TO athlyon_company_provisioner;
GRANT SELECT(application_id,reviewer_id,decision,reason_code,company_checks_fixture_complete) ON company_application_review_fixture TO athlyon_company_provisioner;
CREATE POLICY provision_admin_exact ON admin_principal FOR SELECT TO athlyon_company_provisioner USING(auth_subject=ctx_subject() OR auth_subject=nullif(current_setting('athlyon.provision_subject',true),'')::uuid);
CREATE POLICY provision_application_exact ON company_application_fixture FOR SELECT TO athlyon_company_provisioner USING(id=nullif(current_setting('athlyon.provision_application',true),'')::uuid);
CREATE POLICY provision_review_exact ON company_application_review_fixture FOR SELECT TO athlyon_company_provisioner USING(application_id=nullif(current_setting('athlyon.provision_application',true),'')::uuid);
CREATE POLICY provision_applicant_exact ON application_applicant_fixture FOR SELECT TO athlyon_company_provisioner USING(id=nullif(current_setting('athlyon.provision_applicant',true),'')::uuid);
-- Restrict uniqueness to explicitly synthetic namespace; real global company deduplication
-- requires migration review and business/legal ownership verification.
CREATE UNIQUE INDEX company_fixture_cnpj_unique ON athlyon.company(cnpj) WHERE cnpj ~ '^DEMO[A-Z0-9]{8}[0-9]{2}$';
GRANT INSERT(id,name) ON athlyon.tenant TO athlyon_company_provisioner;
GRANT INSERT(tenant_id,id,legal_name,cnpj) ON athlyon.company TO athlyon_company_provisioner;
GRANT INSERT(tenant_id,id,company_id,name) ON athlyon.unit TO athlyon_company_provisioner;
GRANT INSERT(id,auth_subject,enabled) ON athlyon.principal TO athlyon_company_provisioner;
GRANT INSERT(tenant_id,id,principal_id,unit_id,role_name,enabled) ON athlyon.membership TO athlyon_company_provisioner;
CREATE POLICY provision_tenant_insert ON athlyon.tenant FOR INSERT TO athlyon_company_provisioner WITH CHECK(id=nullif(current_setting('athlyon.provision_tenant',true),'')::uuid AND name ~ '^Academia Exemplo ');
CREATE POLICY provision_company_insert ON athlyon.company FOR INSERT TO athlyon_company_provisioner WITH CHECK(tenant_id=nullif(current_setting('athlyon.provision_tenant',true),'')::uuid AND id=nullif(current_setting('athlyon.provision_company',true),'')::uuid AND cnpj=current_setting('athlyon.provision_cnpj',true) AND cnpj ~ '^DEMO[A-Z0-9]{8}[0-9]{2}$' AND legal_name ~ '^Empresa Exemplo ');
CREATE POLICY provision_unit_insert ON athlyon.unit FOR INSERT TO athlyon_company_provisioner WITH CHECK(tenant_id=nullif(current_setting('athlyon.provision_tenant',true),'')::uuid AND company_id=nullif(current_setting('athlyon.provision_company',true),'')::uuid AND id=nullif(current_setting('athlyon.provision_unit',true),'')::uuid AND name ~ '^Academia Exemplo ');
CREATE POLICY provision_principal_insert ON athlyon.principal FOR INSERT TO athlyon_company_provisioner WITH CHECK(id=nullif(current_setting('athlyon.provision_principal',true),'')::uuid AND auth_subject=nullif(current_setting('athlyon.provision_subject',true),'')::uuid AND NOT enabled);
CREATE POLICY provision_membership_insert ON athlyon.membership FOR INSERT TO athlyon_company_provisioner WITH CHECK(tenant_id=nullif(current_setting('athlyon.provision_tenant',true),'')::uuid AND id=nullif(current_setting('athlyon.provision_membership',true),'')::uuid AND principal_id=nullif(current_setting('athlyon.provision_principal',true),'')::uuid AND role_name='owner' AND unit_id IS NULL AND NOT enabled AND profile_id IS NULL);
CREATE TABLE company_provisioning_fixture(
 application_id uuid PRIMARY KEY REFERENCES company_application_review_fixture(application_id),
 request_key uuid NOT NULL UNIQUE,
 reviewer_id uuid NOT NULL REFERENCES admin_principal(id),
 applicant_id uuid NOT NULL REFERENCES application_applicant_fixture(id),
 verified_subject uuid NOT NULL UNIQUE,
 cnpj text NOT NULL UNIQUE CHECK(cnpj ~ '^DEMO[A-Z0-9]{8}[0-9]{2}$'),
 tenant_id uuid NOT NULL UNIQUE REFERENCES athlyon.tenant(id),
 company_id uuid NOT NULL UNIQUE,
 unit_id uuid NOT NULL UNIQUE,
 principal_id uuid NOT NULL UNIQUE REFERENCES athlyon.principal(id),
 membership_id uuid NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(tenant_id,company_id) REFERENCES athlyon.company(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES athlyon.unit(tenant_id,id),
 FOREIGN KEY(tenant_id,membership_id) REFERENCES athlyon.membership(tenant_id,id)
);
ALTER TABLE company_provisioning_fixture ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_provisioning_fixture FORCE ROW LEVEL SECURITY;
REVOKE ALL ON company_provisioning_fixture FROM PUBLIC;
GRANT SELECT,INSERT ON company_provisioning_fixture TO athlyon_company_provisioner;
CREATE POLICY provision_receipt_read ON company_provisioning_fixture FOR SELECT TO athlyon_company_provisioner USING(application_id=nullif(current_setting('athlyon.provision_application',true),'')::uuid);
CREATE POLICY provision_receipt_insert ON company_provisioning_fixture FOR INSERT TO athlyon_company_provisioner WITH CHECK(application_id=nullif(current_setting('athlyon.provision_application',true),'')::uuid AND reviewer_id=nullif(current_setting('athlyon.provision_reviewer',true),'')::uuid AND applicant_id=nullif(current_setting('athlyon.provision_applicant',true),'')::uuid AND verified_subject=nullif(current_setting('athlyon.provision_subject',true),'')::uuid AND tenant_id=nullif(current_setting('athlyon.provision_tenant',true),'')::uuid AND company_id=nullif(current_setting('athlyon.provision_company',true),'')::uuid AND unit_id=nullif(current_setting('athlyon.provision_unit',true),'')::uuid AND principal_id=nullif(current_setting('athlyon.provision_principal',true),'')::uuid AND membership_id=nullif(current_setting('athlyon.provision_membership',true),'')::uuid AND cnpj=current_setting('athlyon.provision_cnpj',true));
CREATE FUNCTION provision_company_fixture(p_application uuid,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,athlyon_platform AS $$
DECLARE a record; reviewer uuid; s uuid; r company_provisioning_fixture%ROWTYPE;
 t uuid; c uuid; u uuid; p uuid; m uuid;
BEGIN
 IF p_application IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid fixture request' USING ERRCODE='22023'; END IF;
 -- Session subject is installed only by isolated trusted AAL2 service.
 PERFORM set_config('athlyon.provision_subject','',true);
 SELECT id INTO reviewer FROM admin_principal WHERE auth_subject=ctx_subject() AND enabled;
 IF reviewer IS NULL THEN RAISE EXCEPTION 'Denied' USING ERRCODE='42501'; END IF;
 PERFORM set_config('athlyon.provision_application',p_application::text,true);
 PERFORM pg_advisory_xact_lock(hashtextextended('company-provisioning:'||p_application::text,0));
 SELECT ca.id,ca.applicant_id,ca.cnpj,ca.legal_name,ca.trade_name,ca.declared_units,ca.representative_role INTO a
 FROM company_application_fixture ca JOIN company_application_review_fixture cr ON cr.application_id=ca.id
 WHERE ca.id=p_application AND cr.reviewer_id=reviewer AND cr.decision='approved_fixture' AND cr.reason_code='company_checks_fixture_complete' AND cr.company_checks_fixture_complete;
 IF NOT FOUND OR a.declared_units<>1 OR a.representative_role NOT IN ('owner','legal_representative') THEN RAISE EXCEPTION 'Approved one-unit fixture with original reviewer required' USING ERRCODE='23514'; END IF;
 PERFORM set_config('athlyon.provision_applicant',a.applicant_id::text,true);
 SELECT auth_subject INTO s FROM application_applicant_fixture WHERE id=a.applicant_id AND enabled;
 IF s IS NULL THEN RAISE EXCEPTION 'Applicant unavailable' USING ERRCODE='23514'; END IF;
 PERFORM set_config('athlyon.provision_subject',s::text,true);
 IF EXISTS(SELECT 1 FROM admin_principal WHERE auth_subject=s) THEN RAISE EXCEPTION 'Separate fixture subject required' USING ERRCODE='23514'; END IF;
 SELECT * INTO r FROM company_provisioning_fixture WHERE application_id=p_application;
 IF FOUND THEN
  IF r.request_key<>p_request OR r.reviewer_id<>reviewer OR r.verified_subject<>s THEN RAISE EXCEPTION 'Provisioning conflict' USING ERRCODE='23505'; END IF;
 ELSE
  t:=gen_random_uuid(); c:=gen_random_uuid(); u:=gen_random_uuid(); p:=gen_random_uuid(); m:=gen_random_uuid();
  PERFORM set_config('athlyon.provision_reviewer',reviewer::text,true),set_config('athlyon.provision_tenant',t::text,true),set_config('athlyon.provision_company',c::text,true),set_config('athlyon.provision_unit',u::text,true),set_config('athlyon.provision_principal',p::text,true),set_config('athlyon.provision_membership',m::text,true),set_config('athlyon.provision_cnpj',a.cnpj,true);
  INSERT INTO athlyon.tenant(id,name) VALUES(t,a.trade_name);
  INSERT INTO athlyon.company(tenant_id,id,legal_name,cnpj) VALUES(t,c,a.legal_name,a.cnpj);
  INSERT INTO athlyon.unit(tenant_id,id,company_id,name) VALUES(t,u,c,a.trade_name);
  INSERT INTO athlyon.principal(id,auth_subject,enabled) VALUES(p,s,false);
  INSERT INTO athlyon.membership(tenant_id,id,principal_id,unit_id,role_name,enabled) VALUES(t,m,p,NULL,'owner',false);
  INSERT INTO company_provisioning_fixture(application_id,request_key,reviewer_id,applicant_id,verified_subject,cnpj,tenant_id,company_id,unit_id,principal_id,membership_id)
   VALUES(p_application,p_request,reviewer,a.applicant_id,s,a.cnpj,t,c,u,p,m) RETURNING * INTO r;
 END IF;
 RETURN jsonb_build_object('synthetic',true,'applicationId',r.application_id,'tenantId',r.tenant_id,'companyId',r.company_id,'unitId',r.unit_id,'principalId',r.principal_id,'membershipId',r.membership_id,'createdAt',r.created_at,'ownerEnabled',false,'realAccessEnabled',false,'trialStarted',false,'billingCreated',false,'contractAccepted',false);
END $$;
REVOKE ALL ON FUNCTION provision_company_fixture(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION provision_company_fixture(uuid,uuid) TO athlyon_company_provision_executor;
ALTER FUNCTION provision_company_fixture(uuid,uuid) OWNER TO athlyon_company_provisioner;

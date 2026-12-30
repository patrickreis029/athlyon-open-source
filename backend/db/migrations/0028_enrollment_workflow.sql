-- Local-only atomic enrollment completion. Reuses the already limited NOLOGIN
-- athlyon_domain role for this exact state transition; no application role
-- gains direct UPDATE privilege on enrollment/contract.
SET search_path=athlyon,pg_catalog;
CREATE FUNCTION enrollmentflow_sign_accepted(p_tenant uuid,p_unit uuid,p_enrollment uuid,p_contract uuid,p_acceptance text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NOT can_unit(p_tenant,p_unit,'identity.link') OR NOT can_unit(p_tenant,p_unit,'domain.simulate') THEN
  RAISE EXCEPTION 'Owner fixture authorization required' USING ERRCODE='42501';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM contract_term_acceptance a JOIN enrollment_contract_term d
   ON (d.tenant_id,d.unit_id,d.enrollment_id,d.document_hash)=(a.tenant_id,a.unit_id,a.enrollment_id,a.document_hash)
  WHERE a.tenant_id=p_tenant AND a.unit_id=p_unit AND a.enrollment_id=p_enrollment
   AND a.actor_id=ctx_actor() AND a.acceptance_ref=p_acceptance
 ) THEN RAISE EXCEPTION 'Matching accepted fixture document required' USING ERRCODE='23514'; END IF;
 UPDATE contract SET status='signed',acceptance_ref=p_acceptance,signed_at=now()
 WHERE tenant_id=p_tenant AND unit_id=p_unit AND enrollment_id=p_enrollment AND id=p_contract AND status='pending';
 IF NOT FOUND THEN RAISE EXCEPTION 'Pending contract required' USING ERRCODE='23514'; END IF;
 UPDATE enrollment SET status='pending_payment' WHERE tenant_id=p_tenant AND unit_id=p_unit AND id=p_enrollment AND status='pending_contract';
 IF NOT FOUND THEN RAISE EXCEPTION 'Pending enrollment required' USING ERRCODE='23514'; END IF;
END $$;
ALTER FUNCTION enrollmentflow_sign_accepted(uuid,uuid,uuid,uuid,text) OWNER TO athlyon_domain;
REVOKE ALL ON FUNCTION enrollmentflow_sign_accepted(uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION enrollmentflow_sign_accepted(uuid,uuid,uuid,uuid,text) TO athlyon_app;

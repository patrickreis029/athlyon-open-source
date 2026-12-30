SET search_path = athlyon, pg_catalog;
-- Context integration boundary: only trusted backend establishes these values. In production actor/tenant
-- context must be derived from a verified session and membership server-side
-- and set locally inside a transaction. This SQL role is never a user login.
CREATE FUNCTION ctx_actor() RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog AS
  $$ SELECT nullif(current_setting('athlyon.actor',true),'')::uuid $$;
CREATE FUNCTION ctx_tenant() RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog AS
  $$ SELECT nullif(current_setting('athlyon.tenant',true),'')::uuid $$;
CREATE FUNCTION ctx_unit() RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog AS
  $$ SELECT nullif(current_setting('athlyon.unit',true),'')::uuid $$;

-- Invoker helpers do not bypass RLS. Membership RLS is nonrecursive; clients
-- cannot add or change any principal, membership, tenant, company or unit.
CREATE FUNCTION role_permits(p_role text,p_permission text) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER
  SET search_path = pg_catalog AS $$
  SELECT CASE p_role
    WHEN 'owner' THEN p_permission IN ('read','student.write','plan.write','enrollment.write','invoice.read','invoice.write','audit.read','identity.link','domain.simulate')
    WHEN 'manager' THEN p_permission IN ('read','student.write','plan.write','enrollment.write','invoice.read')
    WHEN 'reception' THEN p_permission IN ('read','student.write','enrollment.write')
    WHEN 'finance' THEN p_permission IN ('read','invoice.read','invoice.write')
    WHEN 'auditor' THEN p_permission IN ('audit.read')
    ELSE false END
  $$;
CREATE FUNCTION can_unit(p_tenant uuid,p_unit uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog, athlyon AS $$
    SELECT p_tenant=ctx_tenant() AND (ctx_unit() IS NULL OR p_unit=ctx_unit()) AND EXISTS(
      SELECT 1 FROM membership m
      WHERE m.tenant_id=p_tenant AND m.principal_id=ctx_actor() AND m.enabled
      AND (m.unit_id IS NULL OR m.unit_id=p_unit)
      AND role_permits(m.role_name,p_permission)
    )
  $$;

ALTER TABLE tenant ENABLE ROW LEVEL SECURITY; ALTER TABLE tenant FORCE ROW LEVEL SECURITY;
ALTER TABLE company ENABLE ROW LEVEL SECURITY; ALTER TABLE company FORCE ROW LEVEL SECURITY;
ALTER TABLE unit ENABLE ROW LEVEL SECURITY; ALTER TABLE unit FORCE ROW LEVEL SECURITY;
ALTER TABLE principal ENABLE ROW LEVEL SECURITY; ALTER TABLE principal FORCE ROW LEVEL SECURITY;
ALTER TABLE membership ENABLE ROW LEVEL SECURITY; ALTER TABLE membership FORCE ROW LEVEL SECURITY;
ALTER TABLE student ENABLE ROW LEVEL SECURITY; ALTER TABLE student FORCE ROW LEVEL SECURITY;
ALTER TABLE student_unit ENABLE ROW LEVEL SECURITY; ALTER TABLE student_unit FORCE ROW LEVEL SECURITY;
ALTER TABLE plan ENABLE ROW LEVEL SECURITY; ALTER TABLE plan FORCE ROW LEVEL SECURITY;
ALTER TABLE enrollment ENABLE ROW LEVEL SECURITY; ALTER TABLE enrollment FORCE ROW LEVEL SECURITY;
ALTER TABLE contract ENABLE ROW LEVEL SECURITY; ALTER TABLE contract FORCE ROW LEVEL SECURITY;
ALTER TABLE invoice ENABLE ROW LEVEL SECURITY; ALTER TABLE invoice FORCE ROW LEVEL SECURITY;
ALTER TABLE entitlement ENABLE ROW LEVEL SECURITY; ALTER TABLE entitlement FORCE ROW LEVEL SECURITY;
ALTER TABLE payment ENABLE ROW LEVEL SECURITY; ALTER TABLE payment FORCE ROW LEVEL SECURITY;
ALTER TABLE payment_event ENABLE ROW LEVEL SECURITY; ALTER TABLE payment_event FORCE ROW LEVEL SECURITY;
ALTER TABLE api_idempotency ENABLE ROW LEVEL SECURITY; ALTER TABLE api_idempotency FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_event ENABLE ROW LEVEL SECURITY; ALTER TABLE audit_event FORCE ROW LEVEL SECURITY;

CREATE POLICY principal_self ON principal FOR SELECT TO athlyon_app, athlyon_domain
 USING(id=ctx_actor() AND enabled);
CREATE POLICY membership_self ON membership FOR SELECT TO athlyon_app, athlyon_domain
 USING(tenant_id=ctx_tenant() AND principal_id=ctx_actor() AND enabled
       AND EXISTS(SELECT 1 FROM principal p WHERE p.id=principal_id AND p.enabled));
CREATE POLICY tenant_read ON tenant FOR SELECT TO athlyon_app, athlyon_domain
 USING(id=ctx_tenant() AND EXISTS(SELECT 1 FROM membership m WHERE m.tenant_id=tenant.id));
CREATE POLICY unit_read ON unit FOR SELECT TO athlyon_app, athlyon_domain
 USING(can_unit(tenant_id,id,'read') OR can_unit(tenant_id,id,'audit.read'));
CREATE POLICY company_read ON company FOR SELECT TO athlyon_app, athlyon_domain
 USING(tenant_id=ctx_tenant() AND (
   can_unit(tenant_id,NULL,'read') OR EXISTS(SELECT 1 FROM unit u WHERE u.tenant_id=company.tenant_id AND u.company_id=company.id)
 ));

CREATE POLICY student_link_select ON student_unit FOR SELECT TO athlyon_app, athlyon_domain
 USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY student_link_writer_insert ON student_unit FOR INSERT TO athlyon_link_writer WITH CHECK(true);
CREATE POLICY student_link_owner_insert ON student_unit FOR INSERT TO athlyon_app
 WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
-- Unlinking existing operational associations requires a dedicated workflow.
CREATE POLICY student_select ON student FOR SELECT TO athlyon_app, athlyon_domain
 USING(tenant_id=ctx_tenant() AND (can_unit(tenant_id,home_unit_id,'read') OR
   EXISTS(SELECT 1 FROM student_unit su WHERE su.tenant_id=student.tenant_id AND su.student_id=student.id)));
CREATE POLICY student_insert ON student FOR INSERT TO athlyon_app
 WITH CHECK(can_unit(tenant_id,home_unit_id,'student.write'));
CREATE POLICY student_update ON student FOR UPDATE TO athlyon_app
 USING(can_unit(tenant_id,home_unit_id,'student.write')) WITH CHECK(can_unit(tenant_id,home_unit_id,'student.write'));
-- No hard delete through ordinary app role; lifecycle and privacy service pending.

CREATE POLICY plan_select ON plan FOR SELECT TO athlyon_app, athlyon_domain USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY plan_insert ON plan FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'plan.write'));
CREATE POLICY plan_update ON plan FOR UPDATE TO athlyon_app
 USING(can_unit(tenant_id,unit_id,'plan.write')) WITH CHECK(can_unit(tenant_id,unit_id,'plan.write'));
-- Retirement is not hard deletion.

CREATE POLICY enrollment_select ON enrollment FOR SELECT TO athlyon_app, athlyon_domain USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY enrollment_insert ON enrollment FOR INSERT TO athlyon_app
 WITH CHECK(can_unit(tenant_id,unit_id,'enrollment.write') AND status='pending_contract');
CREATE POLICY enrollment_update ON enrollment FOR UPDATE TO athlyon_app
 USING(can_unit(tenant_id,unit_id,'enrollment.write') AND status='pending_contract')
 WITH CHECK(can_unit(tenant_id,unit_id,'enrollment.write') AND status='pending_contract');
CREATE POLICY contract_select ON contract FOR SELECT TO athlyon_app, athlyon_domain USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY contract_insert ON contract FOR INSERT TO athlyon_app
 WITH CHECK(can_unit(tenant_id,unit_id,'enrollment.write') AND status='pending');
CREATE POLICY invoice_select ON invoice FOR SELECT TO athlyon_app, athlyon_domain USING(can_unit(tenant_id,unit_id,'invoice.read'));
CREATE POLICY invoice_insert ON invoice FOR INSERT TO athlyon_app
 WITH CHECK(can_unit(tenant_id,unit_id,'invoice.write') AND status='open');
CREATE POLICY entitlement_select ON entitlement FOR SELECT TO athlyon_app, athlyon_domain USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY entitlement_pending_insert ON entitlement FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'invoice.write') AND status='pending');
-- No application writes for entitlement, paid invoices, signed contracts or
-- active enrollment. Future trusted business service + verified payments needed.
CREATE POLICY payment_select ON payment FOR SELECT TO athlyon_app,athlyon_domain USING(can_unit(tenant_id,unit_id,'invoice.read'));
CREATE POLICY domain_payment_event_select ON payment_event FOR SELECT TO athlyon_domain USING(can_unit(tenant_id,unit_id,'domain.simulate'));
CREATE POLICY domain_payment_event_insert ON payment_event FOR INSERT TO athlyon_domain WITH CHECK(can_unit(tenant_id,unit_id,'domain.simulate'));
CREATE POLICY idempotency_select ON api_idempotency FOR SELECT TO athlyon_app,athlyon_domain
 USING(tenant_id=ctx_tenant() AND principal_id=ctx_actor() AND can_unit(tenant_id,unit_id,'read'));
CREATE POLICY idempotency_insert ON api_idempotency FOR INSERT TO athlyon_app,athlyon_domain
 WITH CHECK(tenant_id=ctx_tenant() AND principal_id=ctx_actor() AND can_unit(tenant_id,unit_id,'read'));
CREATE POLICY idempotency_update ON api_idempotency FOR UPDATE TO athlyon_app,athlyon_domain
 USING(tenant_id=ctx_tenant() AND principal_id=ctx_actor() AND can_unit(tenant_id,unit_id,'read'))
 WITH CHECK(tenant_id=ctx_tenant() AND principal_id=ctx_actor() AND can_unit(tenant_id,unit_id,'read'));
CREATE POLICY domain_contract_update ON contract FOR UPDATE TO athlyon_domain USING(can_unit(tenant_id,unit_id,'domain.simulate')) WITH CHECK(can_unit(tenant_id,unit_id,'domain.simulate'));
CREATE POLICY domain_enrollment_update ON enrollment FOR UPDATE TO athlyon_domain USING(can_unit(tenant_id,unit_id,'domain.simulate')) WITH CHECK(can_unit(tenant_id,unit_id,'domain.simulate'));
CREATE POLICY domain_invoice_update ON invoice FOR UPDATE TO athlyon_domain USING(can_unit(tenant_id,unit_id,'domain.simulate')) WITH CHECK(can_unit(tenant_id,unit_id,'domain.simulate'));
CREATE POLICY domain_entitlement_insert ON entitlement FOR INSERT TO athlyon_domain WITH CHECK(can_unit(tenant_id,unit_id,'domain.simulate'));
CREATE POLICY domain_entitlement_update ON entitlement FOR UPDATE TO athlyon_domain USING(can_unit(tenant_id,unit_id,'domain.simulate')) WITH CHECK(can_unit(tenant_id,unit_id,'domain.simulate'));
CREATE POLICY domain_payment_insert ON payment FOR INSERT TO athlyon_domain WITH CHECK(can_unit(tenant_id,unit_id,'domain.simulate'));
CREATE POLICY domain_payment_update ON payment FOR UPDATE TO athlyon_domain USING(can_unit(tenant_id,unit_id,'domain.simulate')) WITH CHECK(can_unit(tenant_id,unit_id,'domain.simulate'));
CREATE POLICY audit_select ON audit_event FOR SELECT TO athlyon_app, athlyon_domain USING(can_unit(tenant_id,unit_id,'audit.read'));
CREATE POLICY audit_insert_writer ON audit_event FOR INSERT TO athlyon_audit_writer WITH CHECK(true);

REVOKE ALL ON ALL TABLES IN SCHEMA athlyon FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA athlyon FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ctx_actor(),ctx_tenant(),ctx_unit(),role_permits(text,text),can_unit(uuid,uuid,text) TO athlyon_app, athlyon_domain;
GRANT EXECUTE ON FUNCTION ctx_actor(),ctx_tenant() TO athlyon_audit_writer;
GRANT SELECT ON ALL TABLES IN SCHEMA athlyon TO athlyon_app, athlyon_domain;
GRANT INSERT (tenant_id,id,home_unit_id,display_name,member_ref) ON student TO athlyon_app;
GRANT UPDATE(display_name,status) ON student TO athlyon_app;
GRANT INSERT (tenant_id,student_id,unit_id) ON student_unit TO athlyon_app;
GRANT INSERT (tenant_id,id,unit_id,name,amount_minor,currency,period), UPDATE(name,amount_minor,status,period) ON plan TO athlyon_app;
GRANT INSERT (tenant_id,id,unit_id,student_id,plan_id,plan_version,starts_on,ends_on), UPDATE(ends_on) ON enrollment TO athlyon_app;
GRANT INSERT (tenant_id,id,unit_id,enrollment_id,template_version) ON contract TO athlyon_app;
GRANT INSERT (tenant_id,id,unit_id,enrollment_id,amount_minor,currency,due_on,cycle_key) ON invoice TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,principal_id,operation,idempotency_key,request_hash,response_status,response_body), UPDATE(response_status,response_body) ON api_idempotency TO athlyon_app,athlyon_domain;
GRANT UPDATE(status,signed_at,acceptance_ref) ON contract TO athlyon_domain;
GRANT UPDATE(status,starts_on,ends_on) ON enrollment TO athlyon_domain;
GRANT UPDATE(status) ON invoice TO athlyon_domain;
GRANT INSERT(tenant_id,id,unit_id,enrollment_id,invoice_id,valid_from,valid_until) ON entitlement TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,enrollment_id,invoice_id,valid_from,valid_until,status), UPDATE(status,valid_from,valid_until) ON entitlement TO athlyon_domain;
GRANT INSERT(tenant_id,id,unit_id,invoice_id,amount_minor,currency,merchant_account_ref,status), UPDATE(status) ON payment TO athlyon_domain;
GRANT INSERT(tenant_id,unit_id,invoice_id,event_id,type,amount_minor) ON payment_event TO athlyon_domain;
GRANT INSERT ON audit_event TO athlyon_audit_writer;
GRANT INSERT ON student_unit TO athlyon_link_writer;
GRANT USAGE ON SEQUENCE audit_event_id_seq TO athlyon_audit_writer;

-- Trigger-only, private security definer with narrowly privileged owner.
-- The runtime role cannot call it directly or edit the resulting log.
CREATE FUNCTION audit_write() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, athlyon AS $$
DECLARE t uuid; u uuid; eid uuid;
BEGIN
  IF TG_OP='DELETE' THEN t:=OLD.tenant_id;
    IF TG_TABLE_NAME='student_unit' THEN eid:=OLD.student_id; ELSE eid:=OLD.id; END IF;
    IF TG_TABLE_NAME='student' THEN u:=OLD.home_unit_id; ELSE u:=OLD.unit_id; END IF;
  ELSE t:=NEW.tenant_id;
    IF TG_TABLE_NAME='student_unit' THEN eid:=NEW.student_id; ELSE eid:=NEW.id; END IF;
    IF TG_TABLE_NAME='student' THEN u:=NEW.home_unit_id; ELSE u:=NEW.unit_id; END IF;
  END IF;
  INSERT INTO audit_event(tenant_id,unit_id,principal_id,entity,entity_id,action)
    VALUES(t,u,ctx_actor(),TG_TABLE_NAME,eid,TG_OP);
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
REVOKE ALL ON FUNCTION audit_write() FROM PUBLIC;
ALTER FUNCTION audit_write() OWNER TO athlyon_audit_writer;
CREATE TRIGGER audit_student AFTER INSERT OR UPDATE OR DELETE ON student FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_plan AFTER INSERT OR UPDATE OR DELETE ON plan FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_enrollment AFTER INSERT OR UPDATE OR DELETE ON enrollment FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_contract AFTER INSERT OR UPDATE OR DELETE ON contract FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_invoice AFTER INSERT OR UPDATE OR DELETE ON invoice FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_entitlement AFTER INSERT OR UPDATE OR DELETE ON entitlement FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_payment AFTER INSERT OR UPDATE OR DELETE ON payment FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_payment_event AFTER INSERT ON payment_event FOR EACH ROW EXECUTE FUNCTION audit_write();

CREATE TRIGGER audit_student_unit AFTER INSERT OR DELETE ON student_unit FOR EACH ROW EXECUTE FUNCTION audit_write();
-- A registered student is linked to the permitted home unit atomically; broader
-- unit links remain an owner-only administrative action.
CREATE FUNCTION link_student_home() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path = pg_catalog, athlyon AS $$
BEGIN
 INSERT INTO student_unit(tenant_id,student_id,unit_id) VALUES(NEW.tenant_id,NEW.id,NEW.home_unit_id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION link_student_home() FROM PUBLIC;
ALTER FUNCTION link_student_home() OWNER TO athlyon_link_writer;
CREATE TRIGGER student_home_link AFTER INSERT ON student FOR EACH ROW EXECUTE FUNCTION link_student_home();

-- Spike LOCAL PostgreSQL/PGlite. Fresh synthetic DB only; NOT a deployable
-- Supabase migration. Roles/context below stand in for a trusted backend.
-- Never allow a browser/client to connect as athlyon_spike_app or choose GUCs.
CREATE ROLE athlyon_spike_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE athlyon_spike_audit_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE athlyon_spike_link_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA athlyon_spike;
REVOKE ALL ON SCHEMA athlyon_spike FROM PUBLIC;
GRANT USAGE ON SCHEMA athlyon_spike TO athlyon_spike_app, athlyon_spike_audit_writer, athlyon_spike_link_writer;
SET search_path = athlyon_spike, pg_catalog;

CREATE TABLE tenant (
  id uuid PRIMARY KEY, name text NOT NULL CHECK (length(trim(name)) > 0)
);
CREATE TABLE company (
  tenant_id uuid REFERENCES tenant(id), id uuid NOT NULL, legal_name text NOT NULL,
  cnpj text NOT NULL CHECK(cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,cnpj)
);
-- CNPJ format (including new alphanumeric form), not check-digit validation.
CREATE TABLE unit (
  tenant_id uuid NOT NULL, id uuid NOT NULL, company_id uuid NOT NULL, name text NOT NULL,
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,company_id) REFERENCES company(tenant_id,id)
);
CREATE TABLE principal (
  id uuid PRIMARY KEY, auth_subject text NOT NULL UNIQUE, enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE membership (
  tenant_id uuid REFERENCES tenant(id), id uuid NOT NULL, principal_id uuid NOT NULL REFERENCES principal(id),
  unit_id uuid NULL, role_name text NOT NULL CHECK(role_name IN ('owner','manager','reception','finance','auditor')),
  enabled boolean NOT NULL DEFAULT true,
  CHECK(role_name <> 'owner' OR unit_id IS NULL),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE UNIQUE INDEX membership_tenant_role ON membership(tenant_id,principal_id,role_name) WHERE unit_id IS NULL;
CREATE UNIQUE INDEX membership_unit_role ON membership(tenant_id,principal_id,unit_id,role_name) WHERE unit_id IS NOT NULL;
CREATE INDEX membership_actor_lookup ON membership(tenant_id,principal_id) WHERE enabled;
CREATE INDEX membership_by_unit ON membership(tenant_id,unit_id);
CREATE INDEX unit_by_company ON unit(tenant_id,company_id);

CREATE TABLE student (
  tenant_id uuid NOT NULL, id uuid NOT NULL, home_unit_id uuid NOT NULL,
  display_name text NOT NULL CHECK(length(trim(display_name))>0),
  archived boolean NOT NULL DEFAULT false,
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,home_unit_id) REFERENCES unit(tenant_id,id)
);
CREATE TABLE student_unit (
  tenant_id uuid NOT NULL, student_id uuid NOT NULL, unit_id uuid NOT NULL,
  PRIMARY KEY(tenant_id,student_id,unit_id),
  FOREIGN KEY(tenant_id,student_id) REFERENCES student(tenant_id,id),
  FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE INDEX student_unit_lookup ON student_unit(tenant_id,unit_id,student_id);
CREATE INDEX student_home ON student(tenant_id,home_unit_id);
CREATE TABLE plan (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL,
  name text NOT NULL CHECK(length(trim(name))>0), amount_minor bigint NOT NULL CHECK(amount_minor>=0),
  currency char(3) NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'), archived boolean NOT NULL DEFAULT false,
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id),
  FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
-- Same student identity can be linked to another unit. Network-wide plans and
-- shared entitlement rules are intentionally beyond this small spike.
CREATE TABLE enrollment (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, student_id uuid NOT NULL, plan_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','suspended','canceled')),
  starts_on date NOT NULL, ends_on date NULL CHECK(ends_on IS NULL OR ends_on>=starts_on),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id),
  FOREIGN KEY(tenant_id,student_id,unit_id) REFERENCES student_unit(tenant_id,student_id,unit_id),
  FOREIGN KEY(tenant_id,unit_id,plan_id) REFERENCES plan(tenant_id,unit_id,id)
);
CREATE INDEX enrollment_by_student ON enrollment(tenant_id,student_id,unit_id);
CREATE INDEX enrollment_by_plan ON enrollment(tenant_id,unit_id,plan_id);
CREATE TABLE contract (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, enrollment_id uuid NOT NULL,
  version integer NOT NULL CHECK(version>0),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','signed','void')),
  signed_at timestamptz, PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,enrollment_id,version),
  CHECK((status='signed')=(signed_at IS NOT NULL)),
  FOREIGN KEY(tenant_id,unit_id,enrollment_id) REFERENCES enrollment(tenant_id,unit_id,id)
);
CREATE INDEX contract_by_enrollment ON contract(tenant_id,unit_id,enrollment_id);
CREATE TABLE invoice (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, enrollment_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor>=0), currency char(3) NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
  due_on date NOT NULL, cycle_key text NOT NULL CHECK(length(cycle_key)>0),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','paid','void')),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,enrollment_id,cycle_key), UNIQUE(tenant_id,unit_id,enrollment_id,id),
  FOREIGN KEY(tenant_id,unit_id,enrollment_id) REFERENCES enrollment(tenant_id,unit_id,id)
);
CREATE INDEX invoice_by_enrollment ON invoice(tenant_id,unit_id,enrollment_id);
CREATE TABLE entitlement (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, enrollment_id uuid NOT NULL,
  invoice_id uuid NOT NULL, valid_from timestamptz NOT NULL, valid_until timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','revoked')),
  PRIMARY KEY(tenant_id,id), CHECK(valid_until>valid_from),
  FOREIGN KEY(tenant_id,unit_id,enrollment_id,invoice_id) REFERENCES invoice(tenant_id,unit_id,enrollment_id,id)
);
CREATE INDEX entitlement_invoice ON entitlement(tenant_id,unit_id,enrollment_id,invoice_id);
CREATE TABLE audit_event (
  tenant_id uuid NOT NULL REFERENCES tenant(id), id bigint GENERATED ALWAYS AS IDENTITY,
  unit_id uuid NOT NULL, principal_id uuid REFERENCES principal(id),
  entity text NOT NULL, entity_id uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('INSERT','UPDATE','DELETE')),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE INDEX audit_by_unit ON audit_event(tenant_id,unit_id,occurred_at);

-- The only use of GUC is a synthetic stand-in here. In production actor/tenant
-- context must be derived from a verified session and membership server-side
-- and set locally inside a transaction. This SQL role is never a user login.
CREATE FUNCTION ctx_actor() RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog AS
  $$ SELECT nullif(current_setting('athlyon_spike.actor',true),'')::uuid $$;
CREATE FUNCTION ctx_tenant() RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog AS
  $$ SELECT nullif(current_setting('athlyon_spike.tenant',true),'')::uuid $$;

-- Invoker helpers do not bypass RLS. Membership RLS is nonrecursive; clients
-- cannot add or change any principal, membership, tenant, company or unit.
CREATE FUNCTION role_permits(p_role text,p_permission text) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER
  SET search_path = pg_catalog AS $$
  SELECT CASE p_role
    WHEN 'owner' THEN p_permission IN ('read','student.write','plan.write','enrollment.write','invoice.read','invoice.write','audit.read','identity.link')
    WHEN 'manager' THEN p_permission IN ('read','student.write','plan.write','enrollment.write','invoice.read')
    WHEN 'reception' THEN p_permission IN ('read','student.write','enrollment.write')
    WHEN 'finance' THEN p_permission IN ('read','invoice.read','invoice.write')
    WHEN 'auditor' THEN p_permission IN ('audit.read')
    ELSE false END
  $$;
CREATE FUNCTION can_unit(p_tenant uuid,p_unit uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
  SET search_path = pg_catalog, athlyon_spike AS $$
    SELECT p_tenant=ctx_tenant() AND EXISTS(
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
ALTER TABLE audit_event ENABLE ROW LEVEL SECURITY; ALTER TABLE audit_event FORCE ROW LEVEL SECURITY;

CREATE POLICY principal_self ON principal FOR SELECT TO athlyon_spike_app
 USING(id=ctx_actor() AND enabled);
CREATE POLICY membership_self ON membership FOR SELECT TO athlyon_spike_app
 USING(tenant_id=ctx_tenant() AND principal_id=ctx_actor() AND enabled
       AND EXISTS(SELECT 1 FROM principal p WHERE p.id=principal_id AND p.enabled));
CREATE POLICY tenant_read ON tenant FOR SELECT TO athlyon_spike_app
 USING(id=ctx_tenant() AND EXISTS(SELECT 1 FROM membership m WHERE m.tenant_id=tenant.id));
CREATE POLICY unit_read ON unit FOR SELECT TO athlyon_spike_app
 USING(can_unit(tenant_id,id,'read') OR can_unit(tenant_id,id,'audit.read'));
CREATE POLICY company_read ON company FOR SELECT TO athlyon_spike_app
 USING(tenant_id=ctx_tenant() AND (
   can_unit(tenant_id,NULL,'read') OR EXISTS(SELECT 1 FROM unit u WHERE u.tenant_id=company.tenant_id AND u.company_id=company.id)
 ));

CREATE POLICY student_link_select ON student_unit FOR SELECT TO athlyon_spike_app
 USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY student_link_writer_insert ON student_unit FOR INSERT TO athlyon_spike_link_writer WITH CHECK(true);
CREATE POLICY student_link_owner_insert ON student_unit FOR INSERT TO athlyon_spike_app
 WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY student_link_owner_delete ON student_unit FOR DELETE TO athlyon_spike_app
 USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY student_select ON student FOR SELECT TO athlyon_spike_app
 USING(tenant_id=ctx_tenant() AND (can_unit(tenant_id,home_unit_id,'read') OR
   EXISTS(SELECT 1 FROM student_unit su WHERE su.tenant_id=student.tenant_id AND su.student_id=student.id)));
CREATE POLICY student_insert ON student FOR INSERT TO athlyon_spike_app
 WITH CHECK(can_unit(tenant_id,home_unit_id,'student.write'));
CREATE POLICY student_update ON student FOR UPDATE TO athlyon_spike_app
 USING(can_unit(tenant_id,home_unit_id,'student.write')) WITH CHECK(can_unit(tenant_id,home_unit_id,'student.write'));
-- Hard delete limited to unlinked rows and authorized owner; real retention
-- and privacy workflows will replace this narrow local test behavior.
CREATE POLICY student_delete ON student FOR DELETE TO athlyon_spike_app
 USING(can_unit(tenant_id,home_unit_id,'identity.link'));

CREATE POLICY plan_select ON plan FOR SELECT TO athlyon_spike_app USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY plan_insert ON plan FOR INSERT TO athlyon_spike_app WITH CHECK(can_unit(tenant_id,unit_id,'plan.write'));
CREATE POLICY plan_update ON plan FOR UPDATE TO athlyon_spike_app
 USING(can_unit(tenant_id,unit_id,'plan.write')) WITH CHECK(can_unit(tenant_id,unit_id,'plan.write'));
CREATE POLICY plan_delete ON plan FOR DELETE TO athlyon_spike_app USING(can_unit(tenant_id,unit_id,'plan.write'));

CREATE POLICY enrollment_select ON enrollment FOR SELECT TO athlyon_spike_app USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY enrollment_insert ON enrollment FOR INSERT TO athlyon_spike_app
 WITH CHECK(can_unit(tenant_id,unit_id,'enrollment.write') AND status='pending');
CREATE POLICY enrollment_update ON enrollment FOR UPDATE TO athlyon_spike_app
 USING(can_unit(tenant_id,unit_id,'enrollment.write') AND status='pending')
 WITH CHECK(can_unit(tenant_id,unit_id,'enrollment.write') AND status='pending');
CREATE POLICY contract_select ON contract FOR SELECT TO athlyon_spike_app USING(can_unit(tenant_id,unit_id,'read'));
CREATE POLICY contract_insert ON contract FOR INSERT TO athlyon_spike_app
 WITH CHECK(can_unit(tenant_id,unit_id,'enrollment.write') AND status='draft');
CREATE POLICY invoice_select ON invoice FOR SELECT TO athlyon_spike_app USING(can_unit(tenant_id,unit_id,'invoice.read'));
CREATE POLICY invoice_insert ON invoice FOR INSERT TO athlyon_spike_app
 WITH CHECK(can_unit(tenant_id,unit_id,'invoice.write') AND status='open');
CREATE POLICY entitlement_select ON entitlement FOR SELECT TO athlyon_spike_app USING(can_unit(tenant_id,unit_id,'read'));
-- No application writes for entitlement, paid invoices, signed contracts or
-- active enrollment. Future trusted business service + verified payments needed.
CREATE POLICY audit_select ON audit_event FOR SELECT TO athlyon_spike_app USING(can_unit(tenant_id,unit_id,'audit.read'));
CREATE POLICY audit_insert_writer ON audit_event FOR INSERT TO athlyon_spike_audit_writer WITH CHECK(true);

REVOKE ALL ON ALL TABLES IN SCHEMA athlyon_spike FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA athlyon_spike FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ctx_actor(),ctx_tenant(),role_permits(text,text),can_unit(uuid,uuid,text) TO athlyon_spike_app;
GRANT EXECUTE ON FUNCTION ctx_actor(),ctx_tenant() TO athlyon_spike_audit_writer;
GRANT SELECT ON ALL TABLES IN SCHEMA athlyon_spike TO athlyon_spike_app;
GRANT INSERT (tenant_id,id,home_unit_id,display_name) ON student TO athlyon_spike_app;
GRANT UPDATE(display_name,archived), DELETE ON student TO athlyon_spike_app;
GRANT INSERT (tenant_id,student_id,unit_id), DELETE ON student_unit TO athlyon_spike_app;
GRANT INSERT (tenant_id,id,unit_id,name,amount_minor,currency), UPDATE(name,amount_minor,archived), DELETE ON plan TO athlyon_spike_app;
GRANT INSERT (tenant_id,id,unit_id,student_id,plan_id,starts_on,ends_on), UPDATE(ends_on) ON enrollment TO athlyon_spike_app;
GRANT INSERT (tenant_id,id,unit_id,enrollment_id,version) ON contract TO athlyon_spike_app;
GRANT INSERT (tenant_id,id,unit_id,enrollment_id,amount_minor,currency,due_on,cycle_key) ON invoice TO athlyon_spike_app;
GRANT INSERT ON audit_event TO athlyon_spike_audit_writer;
GRANT INSERT ON student_unit TO athlyon_spike_link_writer;
GRANT USAGE ON SEQUENCE audit_event_id_seq TO athlyon_spike_audit_writer;

-- Trigger-only, private security definer with narrowly privileged owner.
-- The runtime role cannot call it directly or edit the resulting log.
CREATE FUNCTION audit_write() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, athlyon_spike AS $$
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
ALTER FUNCTION audit_write() OWNER TO athlyon_spike_audit_writer;
CREATE TRIGGER audit_student AFTER INSERT OR UPDATE OR DELETE ON student FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_plan AFTER INSERT OR UPDATE OR DELETE ON plan FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_enrollment AFTER INSERT OR UPDATE OR DELETE ON enrollment FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_contract AFTER INSERT OR UPDATE OR DELETE ON contract FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_invoice AFTER INSERT OR UPDATE OR DELETE ON invoice FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_entitlement AFTER INSERT OR UPDATE OR DELETE ON entitlement FOR EACH ROW EXECUTE FUNCTION audit_write();

CREATE TRIGGER audit_student_unit AFTER INSERT OR DELETE ON student_unit FOR EACH ROW EXECUTE FUNCTION audit_write();
-- A registered student is linked to the permitted home unit atomically; broader
-- unit links remain an owner-only administrative action.
CREATE FUNCTION link_student_home() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path = pg_catalog, athlyon_spike AS $$
BEGIN
 INSERT INTO student_unit(tenant_id,student_id,unit_id) VALUES(NEW.tenant_id,NEW.id,NEW.home_unit_id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION link_student_home() FROM PUBLIC;
ALTER FUNCTION link_student_home() OWNER TO athlyon_spike_link_writer;
CREATE TRIGGER student_home_link AFTER INSERT ON student FOR EACH ROW EXECUTE FUNCTION link_student_home();

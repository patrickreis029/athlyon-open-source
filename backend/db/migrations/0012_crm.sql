-- CRM sandbox: no addresses, phone/email, message body, campaign delivery or
-- connection credentials. Every entity is scoped to one tenant + unit.
SET search_path=athlyon,pg_catalog;
CREATE TABLE crm_lead(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 3 AND 120 AND name ~ '^Lead (Exemplo|Demo|Demonstração)( |$)'),
 origin text NOT NULL CHECK(origin IN('walk_in','referral','website','social','other')),
 student_id uuid,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 FOREIGN KEY(tenant_id,student_id) REFERENCES student(tenant_id,id)
);
CREATE TABLE crm_opportunity(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,lead_id uuid NOT NULL,
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 3 AND 100 AND title ~ '^Oportunidade (Exemplo|Demo|Demonstração)( |$)'),
 stage text NOT NULL DEFAULT 'new' CHECK(stage IN('new','contacted','qualified','proposal','won','lost')),
 student_id uuid,closed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,lead_id) REFERENCES crm_lead(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,student_id) REFERENCES student(tenant_id,id),
 CHECK((stage='won')=(student_id IS NOT NULL)),CHECK((stage IN('won','lost'))=(closed_at IS NOT NULL))
);
CREATE TABLE crm_task(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,opportunity_id uuid NOT NULL,
 title text NOT NULL CHECK(title IN('initial_contact','follow_up','visit','negotiation','retention')),
 due_at timestamptz NOT NULL,status text NOT NULL DEFAULT 'planned' CHECK(status IN('planned','completed')),
 completed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,opportunity_id) REFERENCES crm_opportunity(tenant_id,unit_id,id),
 CHECK((status='completed')=(completed_at IS NOT NULL))
);
-- Immutable activity timeline has no free-form message body.
CREATE TABLE crm_activity(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),unit_id uuid NOT NULL,
 entity_type text NOT NULL CHECK(entity_type IN('lead','opportunity','task')),
 entity_id uuid NOT NULL,action text NOT NULL CHECK(action IN('created','stage_changed','converted','completed','student_linked')),
 previous_stage text,current_stage text,occurred_at timestamptz NOT NULL DEFAULT now(),
 actor_id uuid NOT NULL REFERENCES principal(id),
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE INDEX crm_lead_unit_idx ON crm_lead(tenant_id,unit_id,created_at);
CREATE INDEX crm_opportunity_stage_idx ON crm_opportunity(tenant_id,unit_id,stage);
CREATE INDEX crm_task_due_idx ON crm_task(tenant_id,unit_id,status,due_at);
CREATE INDEX crm_activity_unit_idx ON crm_activity(tenant_id,unit_id,occurred_at);
ALTER TABLE crm_lead ENABLE ROW LEVEL SECURITY; ALTER TABLE crm_lead FORCE ROW LEVEL SECURITY;
ALTER TABLE crm_opportunity ENABLE ROW LEVEL SECURITY; ALTER TABLE crm_opportunity FORCE ROW LEVEL SECURITY;
ALTER TABLE crm_task ENABLE ROW LEVEL SECURITY; ALTER TABLE crm_task FORCE ROW LEVEL SECURITY;
ALTER TABLE crm_activity ENABLE ROW LEVEL SECURITY; ALTER TABLE crm_activity FORCE ROW LEVEL SECURITY;
CREATE POLICY crm_lead_scope ON crm_lead FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY crm_opportunity_scope ON crm_opportunity FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY crm_task_scope ON crm_task FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY crm_activity_read ON crm_activity FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
-- Activity writer has only INSERT privilege; runtime cannot fabricate log rows.
CREATE ROLE athlyon_crm_activity_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_crm_activity_writer;
GRANT EXECUTE ON FUNCTION ctx_actor(),ctx_tenant(),ctx_unit() TO athlyon_crm_activity_writer;
GRANT INSERT ON crm_activity TO athlyon_crm_activity_writer;
CREATE POLICY crm_activity_writer ON crm_activity FOR INSERT TO athlyon_crm_activity_writer WITH CHECK(tenant_id=ctx_tenant() AND unit_id=ctx_unit() AND actor_id=ctx_actor());
REVOKE ALL ON crm_lead,crm_opportunity,crm_task,crm_activity FROM PUBLIC;
GRANT SELECT ON crm_lead,crm_opportunity,crm_task,crm_activity TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,name,origin),UPDATE(student_id) ON crm_lead TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,lead_id,title),UPDATE(stage,student_id,closed_at) ON crm_opportunity TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,opportunity_id,title,due_at),UPDATE(status,completed_at) ON crm_task TO athlyon_app;
CREATE FUNCTION crm_lead_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF OLD.student_id IS NOT NULL AND NEW.student_id IS DISTINCT FROM OLD.student_id THEN RAISE EXCEPTION 'CRM identity link immutable' USING ERRCODE='23514'; END IF;
 IF NEW.student_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM student s WHERE s.tenant_id=NEW.tenant_id AND s.home_unit_id=NEW.unit_id AND s.id=NEW.student_id AND s.status='registered') THEN
  RAISE EXCEPTION 'Student not eligible in scope' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_lead_guard BEFORE UPDATE ON crm_lead FOR EACH ROW EXECUTE FUNCTION crm_lead_guard();
CREATE FUNCTION crm_opportunity_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF OLD.stage IN('won','lost') OR NOT (
  (OLD.stage='new' AND NEW.stage IN('contacted','lost')) OR
  (OLD.stage='contacted' AND NEW.stage IN('qualified','lost')) OR
  (OLD.stage='qualified' AND NEW.stage IN('proposal','won','lost')) OR
  (OLD.stage='proposal' AND NEW.stage IN('qualified','won','lost'))
 ) THEN RAISE EXCEPTION 'Invalid CRM stage transition' USING ERRCODE='23514'; END IF;
 IF NEW.stage='won' AND NOT EXISTS(SELECT 1 FROM crm_lead l JOIN student s ON s.tenant_id=l.tenant_id AND s.id=l.student_id WHERE l.tenant_id=NEW.tenant_id AND l.unit_id=NEW.unit_id AND l.id=NEW.lead_id AND l.student_id=NEW.student_id AND s.home_unit_id=NEW.unit_id AND s.status='registered') THEN
  RAISE EXCEPTION 'Conversion requires a matching existing scoped student' USING ERRCODE='23514';
 END IF;
 IF NEW.stage IN('won','lost') THEN NEW.closed_at:=now();ELSE NEW.closed_at:=NULL;END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_opportunity_guard BEFORE UPDATE ON crm_opportunity FOR EACH ROW EXECUTE FUNCTION crm_opportunity_guard();
CREATE FUNCTION crm_task_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT 1 FROM crm_opportunity o WHERE o.tenant_id=NEW.tenant_id AND o.unit_id=NEW.unit_id AND o.id=NEW.opportunity_id AND o.stage NOT IN('won','lost')) THEN
   RAISE EXCEPTION 'Opportunity closed or missing' USING ERRCODE='23514';
  END IF;
 ELSE
  IF OLD.status<>'planned' OR NEW.status<>'completed' THEN RAISE EXCEPTION 'Task transition invalid' USING ERRCODE='23514'; END IF;
  NEW.completed_at:=now();
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_task_guard BEFORE INSERT OR UPDATE ON crm_task FOR EACH ROW EXECUTE FUNCTION crm_task_guard();
CREATE FUNCTION crm_record_activity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,athlyon AS $$
DECLARE k text; a text; before_stage text;after_stage text;
BEGIN
 k:=CASE TG_TABLE_NAME WHEN 'crm_lead' THEN 'lead' WHEN 'crm_opportunity' THEN 'opportunity' ELSE 'task' END;
 IF k='opportunity' THEN
  after_stage:=NEW.stage;
  IF TG_OP='INSERT' THEN a:='created'; ELSE before_stage:=OLD.stage; IF NEW.stage='won' THEN a:='converted'; ELSE a:='stage_changed'; END IF; END IF;
 ELSIF TG_OP='INSERT' THEN a:='created';
 ELSIF k='lead' THEN a:='student_linked';
 ELSE a:='completed';
 END IF;
 INSERT INTO crm_activity(tenant_id,unit_id,entity_type,entity_id,action,previous_stage,current_stage,actor_id)
 VALUES(NEW.tenant_id,NEW.unit_id,k,NEW.id,a,before_stage,after_stage,ctx_actor());
 RETURN NEW;
END $$;
ALTER FUNCTION crm_record_activity() OWNER TO athlyon_crm_activity_writer;
REVOKE ALL ON FUNCTION crm_lead_guard(),crm_opportunity_guard(),crm_task_guard(),crm_record_activity() FROM PUBLIC;
CREATE TRIGGER crm_lead_history AFTER INSERT OR UPDATE ON crm_lead FOR EACH ROW EXECUTE FUNCTION crm_record_activity();
CREATE TRIGGER crm_opportunity_history AFTER INSERT OR UPDATE ON crm_opportunity FOR EACH ROW EXECUTE FUNCTION crm_record_activity();
CREATE TRIGGER crm_task_history AFTER INSERT OR UPDATE ON crm_task FOR EACH ROW EXECUTE FUNCTION crm_record_activity();
CREATE TRIGGER audit_crm_lead AFTER INSERT OR UPDATE ON crm_lead FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_crm_opportunity AFTER INSERT OR UPDATE ON crm_opportunity FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_crm_task AFTER INSERT OR UPDATE ON crm_task FOR EACH ROW EXECUTE FUNCTION audit_write();
-- Lead identity linkage is committed only together with a won opportunity.
CREATE FUNCTION crm_link_consistency() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NEW.student_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM crm_opportunity o WHERE o.tenant_id=NEW.tenant_id AND o.unit_id=NEW.unit_id AND o.lead_id=NEW.id AND o.stage='won' AND o.student_id=NEW.student_id) THEN
  RAISE EXCEPTION 'CRM identity link requires committed conversion' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION crm_link_consistency() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER crm_link_consistency AFTER UPDATE ON crm_lead DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION crm_link_consistency();

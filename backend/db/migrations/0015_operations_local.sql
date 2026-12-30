SET search_path = athlyon, pg_catalog;
-- Local event outbox and import staging. No external deliveries or credentials.
CREATE ROLE athlyon_event_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA athlyon TO athlyon_event_writer;
GRANT EXECUTE ON FUNCTION ctx_actor() TO athlyon_event_writer;
CREATE TABLE operational_event (
 tenant_id uuid NOT NULL, unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL REFERENCES principal(id), event_type text NOT NULL CHECK(event_type IN
 ('student.created','student.updated','enrollment.created','enrollment.updated','contract.signed','invoice.created','invoice.updated','payment.confirmed','payment.refunded','plan.created','plan.updated')),
 entity_id uuid NOT NULL, entity_state text NULL CHECK(length(entity_state)<=64),
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(), schema_version integer NOT NULL DEFAULT 1 CHECK(schema_version=1),
 PRIMARY KEY(tenant_id,unit_id,id), FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE INDEX operational_event_scope_time ON operational_event(tenant_id,unit_id,occurred_at DESC,id);
ALTER TABLE operational_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_event FORCE ROW LEVEL SECURITY;
CREATE POLICY operational_event_read ON operational_event FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY operational_event_write ON operational_event FOR INSERT TO athlyon_event_writer WITH CHECK(true);
GRANT SELECT ON operational_event TO athlyon_app;
GRANT INSERT ON operational_event TO athlyon_event_writer;
CREATE FUNCTION capture_operational_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,athlyon AS $$
DECLARE row_data jsonb; old_data jsonb; topic text; actor uuid; u uuid; state text;
BEGIN
 actor:=ctx_actor(); IF actor IS NULL THEN RETURN NEW; END IF;
 row_data:=to_jsonb(NEW); IF TG_OP='UPDATE' THEN old_data:=to_jsonb(OLD); END IF;
 u:=COALESCE((row_data->>'unit_id')::uuid,(row_data->>'home_unit_id')::uuid);
 state:=row_data->>'status';
 CASE TG_TABLE_NAME
 WHEN 'student' THEN topic:=CASE WHEN TG_OP='INSERT' THEN 'student.created' ELSE 'student.updated' END;
 WHEN 'plan' THEN topic:=CASE WHEN TG_OP='INSERT' THEN 'plan.created' ELSE 'plan.updated' END;
 WHEN 'enrollment' THEN topic:=CASE WHEN TG_OP='INSERT' THEN 'enrollment.created' ELSE 'enrollment.updated' END;
 WHEN 'contract' THEN IF state='signed' AND (TG_OP='INSERT' OR old_data->>'status' IS DISTINCT FROM state) THEN topic:='contract.signed'; END IF;
 WHEN 'invoice' THEN topic:=CASE WHEN TG_OP='INSERT' THEN 'invoice.created' ELSE 'invoice.updated' END;
 WHEN 'payment' THEN IF state IN ('confirmed','refunded') AND (TG_OP='INSERT' OR old_data->>'status' IS DISTINCT FROM state) THEN topic:='payment.'||state; END IF;
 ELSE topic:=NULL;
 END CASE;
 IF topic IS NOT NULL THEN
  INSERT INTO operational_event(tenant_id,unit_id,actor_id,event_type,entity_id,entity_state)
   VALUES((row_data->>'tenant_id')::uuid,u,actor,topic,(row_data->>'id')::uuid,state);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION capture_operational_event() FROM PUBLIC;
ALTER FUNCTION capture_operational_event() OWNER TO athlyon_event_writer;
CREATE TRIGGER outbox_student AFTER INSERT OR UPDATE ON student FOR EACH ROW EXECUTE FUNCTION capture_operational_event();
CREATE TRIGGER outbox_plan AFTER INSERT OR UPDATE ON plan FOR EACH ROW EXECUTE FUNCTION capture_operational_event();
CREATE TRIGGER outbox_enrollment AFTER INSERT OR UPDATE ON enrollment FOR EACH ROW EXECUTE FUNCTION capture_operational_event();
CREATE TRIGGER outbox_contract AFTER INSERT OR UPDATE ON contract FOR EACH ROW EXECUTE FUNCTION capture_operational_event();
CREATE TRIGGER outbox_invoice AFTER INSERT OR UPDATE ON invoice FOR EACH ROW EXECUTE FUNCTION capture_operational_event();
CREATE TRIGGER outbox_payment AFTER INSERT OR UPDATE ON payment FOR EACH ROW EXECUTE FUNCTION capture_operational_event();

CREATE TABLE event_subscription_local (
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),event_types text[] NOT NULL,
 enabled boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,unit_id,id),FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 CHECK(cardinality(event_types) BETWEEN 1 AND 11),
 CHECK(event_types <@ ARRAY['student.created','student.updated','enrollment.created','enrollment.updated','contract.signed','invoice.created','invoice.updated','payment.confirmed','payment.refunded','plan.created','plan.updated']::text[])
);
CREATE TABLE event_delivery_local (
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),subscription_id uuid NOT NULL,event_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'simulated_recorded' CHECK(status='simulated_recorded'),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,subscription_id,event_id),
 FOREIGN KEY(tenant_id,unit_id,subscription_id) REFERENCES event_subscription_local(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,event_id) REFERENCES operational_event(tenant_id,unit_id,id)
);
ALTER TABLE event_subscription_local ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_subscription_local FORCE ROW LEVEL SECURITY;
ALTER TABLE event_delivery_local ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_delivery_local FORCE ROW LEVEL SECURITY;
CREATE POLICY subscription_read ON event_subscription_local FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY subscription_insert ON event_subscription_local FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY subscription_update ON event_subscription_local FOR UPDATE TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY delivery_read ON event_delivery_local FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY delivery_insert ON event_delivery_local FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link')
 AND EXISTS(SELECT 1 FROM event_subscription_local s JOIN operational_event e ON e.tenant_id=s.tenant_id AND e.unit_id=s.unit_id
 WHERE s.tenant_id=event_delivery_local.tenant_id AND s.unit_id=event_delivery_local.unit_id AND s.id=subscription_id AND e.id=event_id AND s.enabled AND e.event_type=ANY(s.event_types)));
GRANT SELECT,INSERT ON event_subscription_local,event_delivery_local TO athlyon_app;
GRANT UPDATE(enabled) ON event_subscription_local TO athlyon_app;
CREATE TRIGGER audit_event_subscription AFTER INSERT OR UPDATE ON event_subscription_local FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_event_delivery AFTER INSERT ON event_delivery_local FOR EACH ROW EXECUTE FUNCTION audit_write();

-- Import staging stores only labeled synthetic records in the localhost product.
CREATE TABLE import_batch_local (
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 rows_data jsonb NOT NULL CHECK(jsonb_typeof(rows_data)='array' AND jsonb_array_length(rows_data) BETWEEN 1 AND 30),
 status text NOT NULL DEFAULT 'previewed' CHECK(status IN('previewed','committed','aborted')),
 created_at timestamptz NOT NULL DEFAULT now(),committed_at timestamptz,
 PRIMARY KEY(tenant_id,unit_id,id),FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 CHECK((status='committed')=(committed_at IS NOT NULL))
);
CREATE TABLE import_item_local (
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 batch_id uuid NOT NULL,student_id uuid NOT NULL,line_index integer NOT NULL CHECK(line_index BETWEEN 1 AND 30),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,batch_id,line_index),
 FOREIGN KEY(tenant_id,unit_id,batch_id) REFERENCES import_batch_local(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,student_id) REFERENCES student(tenant_id,id)
);
ALTER TABLE import_batch_local ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batch_local FORCE ROW LEVEL SECURITY;
ALTER TABLE import_item_local ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_item_local FORCE ROW LEVEL SECURITY;
CREATE POLICY import_batch_read ON import_batch_local FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY import_batch_insert ON import_batch_local FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND status='previewed');
CREATE POLICY import_batch_update ON import_batch_local FOR UPDATE TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link') AND status='previewed') WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND status IN ('committed','aborted'));
CREATE POLICY import_item_read ON import_item_local FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY import_item_insert ON import_item_local FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND EXISTS(SELECT 1 FROM import_batch_local b WHERE b.tenant_id=import_item_local.tenant_id AND b.unit_id=import_item_local.unit_id AND b.id=batch_id AND b.status='previewed') AND EXISTS(SELECT 1 FROM student s WHERE s.tenant_id=import_item_local.tenant_id AND s.home_unit_id=import_item_local.unit_id AND s.id=student_id));
GRANT SELECT,INSERT ON import_batch_local,import_item_local TO athlyon_app;
GRANT UPDATE(status,committed_at) ON import_batch_local TO athlyon_app;
CREATE TRIGGER audit_import_batch AFTER INSERT OR UPDATE ON import_batch_local FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_import_item AFTER INSERT ON import_item_local FOR EACH ROW EXECUTE FUNCTION audit_write();

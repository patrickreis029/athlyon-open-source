SET search_path=athlyon,pg_catalog;
-- Immutable record of an explicitly reviewed local batch. No session or reservation update.
CREATE TABLE agenda_recurrence_batch(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,class_id uuid NOT NULL,
 rule jsonb NOT NULL CHECK(jsonb_typeof(rule)='object'), rule_hash text NOT NULL CHECK(rule_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id),
 UNIQUE(tenant_id,unit_id,rule_hash),FOREIGN KEY(tenant_id,unit_id,class_id) REFERENCES agenda_class(tenant_id,unit_id,id));
CREATE TABLE agenda_recurrence_occurrence(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,batch_id uuid NOT NULL,session_id uuid NOT NULL,id uuid GENERATED ALWAYS AS (session_id) STORED,
 PRIMARY KEY(tenant_id,batch_id,session_id), UNIQUE(tenant_id,unit_id,session_id),
 FOREIGN KEY(tenant_id,unit_id,batch_id) REFERENCES agenda_recurrence_batch(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,session_id) REFERENCES agenda_session(tenant_id,unit_id,id));
DO $$ DECLARE tab text; BEGIN
 FOREACH tab IN ARRAY ARRAY['agenda_recurrence_batch','agenda_recurrence_occurrence'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY recurrence_read ON %I FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,''identity.link''))',tab);
 EXECUTE format('CREATE POLICY recurrence_insert ON %I FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,''identity.link''))',tab);
 EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',tab);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO athlyon_app',tab);
 EXECUTE format('CREATE TRIGGER recurrence_audit AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION audit_write()',tab);
 END LOOP;
END $$;

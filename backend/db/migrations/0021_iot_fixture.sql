-- Local-only inventory and readiness simulation. No device identity,
-- IP/network address, credential, biometric template, QR payload or control.
SET search_path=athlyon,pg_catalog;
CREATE TABLE iot_fixture_node(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),unit_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN('gateway','device')),
 alias text NOT NULL CHECK(alias ~ '^DEMO-[A-Z0-9_-]{1,30}$'),
 model_alias text NOT NULL CHECK(model_alias ~ '^DEMO-[A-Z0-9_-]{1,40}$'),
 gateway_id uuid,
 modalities text[] NOT NULL DEFAULT ARRAY[]::text[] CHECK(cardinality(modalities)<=4 AND array_position(modalities,NULL) IS NULL
  AND modalities <@ ARRAY['digital','facial','rfid','qr']::text[]),
 documentation_reviewed boolean NOT NULL DEFAULT false,
 privacy_reviewed boolean NOT NULL DEFAULT false,
 contingency_reviewed boolean NOT NULL DEFAULT false,
 readiness text GENERATED ALWAYS AS(CASE
 WHEN documentation_reviewed AND privacy_reviewed AND contingency_reviewed THEN 'awaiting_homologation'
 WHEN documentation_reviewed OR privacy_reviewed OR contingency_reviewed THEN 'local_checklist'
 ELSE 'not_started' END) STORED,
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,alias),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id,gateway_id) REFERENCES iot_fixture_node(tenant_id,unit_id,id),
 CHECK((kind='gateway' AND gateway_id IS NULL AND cardinality(modalities)=0) OR
 (kind='device' AND gateway_id IS NOT NULL AND gateway_id<>id AND cardinality(modalities)>0))
);
CREATE TABLE iot_fixture_heartbeat(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),unit_id uuid NOT NULL,node_id uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,unit_id,node_id) REFERENCES iot_fixture_node(tenant_id,unit_id,id)
);
CREATE INDEX iot_fixture_heartbeat_history ON iot_fixture_heartbeat(tenant_id,unit_id,node_id,recorded_at DESC);
CREATE TABLE student_identification_preference(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),unit_id uuid NOT NULL,student_id uuid NOT NULL,
 preferred_method text NOT NULL CHECK(preferred_method IN('qr','rfid','manual')),
 alternative_method text NOT NULL DEFAULT 'manual' CHECK(alternative_method='manual'),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,student_id),
 FOREIGN KEY(tenant_id,student_id,unit_id) REFERENCES student_unit(tenant_id,student_id,unit_id)
);
ALTER TABLE iot_fixture_node ENABLE ROW LEVEL SECURITY; ALTER TABLE iot_fixture_node FORCE ROW LEVEL SECURITY;
ALTER TABLE iot_fixture_heartbeat ENABLE ROW LEVEL SECURITY; ALTER TABLE iot_fixture_heartbeat FORCE ROW LEVEL SECURITY;
ALTER TABLE student_identification_preference ENABLE ROW LEVEL SECURITY; ALTER TABLE student_identification_preference FORCE ROW LEVEL SECURITY;
CREATE POLICY iot_fixture_owner_node ON iot_fixture_node FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY iot_fixture_owner_heartbeat_read ON iot_fixture_heartbeat FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY iot_fixture_owner_heartbeat_insert ON iot_fixture_heartbeat FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY iot_fixture_owner_preference ON student_identification_preference FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
REVOKE ALL ON iot_fixture_node,iot_fixture_heartbeat,student_identification_preference FROM PUBLIC;
GRANT SELECT ON iot_fixture_node,iot_fixture_heartbeat,student_identification_preference TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,kind,alias,model_alias,gateway_id,modalities),UPDATE(documentation_reviewed,privacy_reviewed,contingency_reviewed) ON iot_fixture_node TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,node_id) ON iot_fixture_heartbeat TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,student_id,preferred_method),UPDATE(preferred_method) ON student_identification_preference TO athlyon_app;

CREATE FUNCTION iot_fixture_validate_parent() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 BEGIN
 IF NEW.kind='device' AND NOT EXISTS(SELECT 1 FROM iot_fixture_node g WHERE g.tenant_id=NEW.tenant_id AND g.unit_id=NEW.unit_id AND g.id=NEW.gateway_id AND g.kind='gateway') THEN
 RAISE EXCEPTION 'Fixture gateway required in same unit' USING ERRCODE='23514'; END IF;
 IF cardinality(NEW.modalities)<>(SELECT count(DISTINCT m) FROM unnest(NEW.modalities) AS m) THEN
 RAISE EXCEPTION 'Duplicate fixture modality' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION iot_fixture_validate_parent() FROM PUBLIC;
CREATE TRIGGER iot_fixture_parent BEFORE INSERT ON iot_fixture_node FOR EACH ROW EXECUTE FUNCTION iot_fixture_validate_parent();
CREATE FUNCTION iot_fixture_timestamp() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS
 $$ BEGIN NEW.updated_at:=clock_timestamp(); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION iot_fixture_timestamp() FROM PUBLIC;
CREATE TRIGGER iot_fixture_node_timestamp BEFORE UPDATE ON iot_fixture_node FOR EACH ROW EXECUTE FUNCTION iot_fixture_timestamp();
CREATE TRIGGER student_identification_preference_timestamp BEFORE UPDATE ON student_identification_preference FOR EACH ROW EXECUTE FUNCTION iot_fixture_timestamp();
-- Reuse the existing audit writer. Heartbeat is a fixture receipt, not
-- telemetry, device liveness, homologation or authority to grant entry.
CREATE TRIGGER audit_iot_fixture_node AFTER INSERT OR UPDATE ON iot_fixture_node FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_iot_fixture_heartbeat AFTER INSERT ON iot_fixture_heartbeat FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_student_identification_preference AFTER INSERT OR UPDATE ON student_identification_preference FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE FUNCTION iot_fixture_status(p_tenant uuid,p_unit uuid,p_node uuid,p_asof timestamptz) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER
 SET search_path=pg_catalog,athlyon AS $$
 SELECT CASE WHEN max(h.recorded_at) IS NULL THEN 'not_observed'
 WHEN max(h.recorded_at)+interval '5 minutes'>p_asof THEN 'fixture_recent' ELSE 'fixture_stale' END
 FROM iot_fixture_node n LEFT JOIN iot_fixture_heartbeat h ON (h.tenant_id,h.unit_id,h.node_id)=(n.tenant_id,n.unit_id,n.id) AND h.recorded_at<=p_asof
 WHERE n.tenant_id=p_tenant AND n.unit_id=p_unit AND n.id=p_node GROUP BY n.id
 $$;
REVOKE ALL ON FUNCTION iot_fixture_status(uuid,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION iot_fixture_status(uuid,uuid,uuid,timestamptz) TO athlyon_app;

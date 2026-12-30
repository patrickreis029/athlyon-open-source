-- Synthetic local check-in lifecycle, deliberately isolated from access and finance.
CREATE TABLE benefit_checkin (
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),unit_id uuid NOT NULL,
 source text NOT NULL CHECK(source IN ('wellhub','totalpass')),
 reference text NOT NULL CHECK(reference ~ '^DEMO-[A-Z0-9_-]{1,60}$'),
 status text NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','validated_fixture','denied_fixture','cancelled')),
 requested_at timestamptz NOT NULL DEFAULT now(),resolved_at timestamptz,
 resolution text CHECK(resolution IN ('validated_fixture','denied_fixture')),cancelled_at timestamptz,
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 UNIQUE(tenant_id,unit_id,source,reference),
 CHECK((resolved_at IS NULL)=(resolution IS NULL)),CHECK((status='cancelled')=(cancelled_at IS NOT NULL)),
 CHECK(status='cancelled' OR (status='requested' AND resolution IS NULL) OR status=resolution)
);
ALTER TABLE benefit_checkin ENABLE ROW LEVEL SECURITY;
ALTER TABLE benefit_checkin FORCE ROW LEVEL SECURITY;
CREATE POLICY benefit_checkin_scope ON benefit_checkin FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
REVOKE ALL ON benefit_checkin FROM PUBLIC;
GRANT SELECT ON benefit_checkin TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,source,reference),UPDATE(status) ON benefit_checkin TO athlyon_app;
CREATE FUNCTION benefit_checkin_transition() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NOT ((OLD.status='requested' AND NEW.status IN('validated_fixture','denied_fixture','cancelled')) OR (OLD.status='validated_fixture' AND NEW.status='cancelled')) THEN
 RAISE EXCEPTION 'Invalid synthetic benefit transition' USING ERRCODE='23514';END IF;
 IF NEW.status='cancelled' THEN NEW.cancelled_at:=now();
 ELSE NEW.resolved_at:=now();NEW.resolution:=NEW.status;END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION benefit_checkin_transition() FROM PUBLIC;
CREATE TRIGGER benefit_guard BEFORE UPDATE ON benefit_checkin FOR EACH ROW EXECUTE FUNCTION benefit_checkin_transition();
CREATE TRIGGER audit_benefit_checkin AFTER INSERT OR UPDATE ON benefit_checkin FOR EACH ROW EXECUTE FUNCTION audit_write();

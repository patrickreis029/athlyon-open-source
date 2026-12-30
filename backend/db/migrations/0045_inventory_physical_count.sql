-- Local, immutable physical count of one SKU. No payment or financial posting.
SET search_path=athlyon,pg_catalog;
CREATE TABLE inventory_physical_count(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 product_id uuid NOT NULL,movement_id uuid, count_ref text NOT NULL CHECK(count_ref ~ '^DEMO-[A-Z0-9_-]{1,70}$'),
 reason text NOT NULL CHECK(reason IN('periodic','discrepancy','damage','other')),
 expected bigint NOT NULL CHECK(expected>=0),ledger_version bigint NOT NULL CHECK(ledger_version>=0),
 counted integer NOT NULL CHECK(counted BETWEEN 0 AND 100000),
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,count_ref),UNIQUE(tenant_id,unit_id,movement_id),
 FOREIGN KEY(tenant_id,unit_id,product_id) REFERENCES inventory_product(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,movement_id) REFERENCES inventory_movement(tenant_id,unit_id,id),
 CHECK((expected=counted)=(movement_id IS NULL)), CHECK(abs(counted::bigint-expected)<=100000)
);
CREATE INDEX inventory_physical_count_history ON inventory_physical_count(tenant_id,unit_id,product_id,created_at DESC,id DESC);
ALTER TABLE inventory_physical_count ENABLE ROW LEVEL SECURITY;ALTER TABLE inventory_physical_count FORCE ROW LEVEL SECURITY;
CREATE POLICY inventory_count_read ON inventory_physical_count FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY inventory_count_insert ON inventory_physical_count FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
REVOKE ALL ON inventory_physical_count FROM PUBLIC;
GRANT SELECT ON inventory_physical_count TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,product_id,movement_id,count_ref,reason,expected,ledger_version,counted) ON inventory_physical_count TO athlyon_app;
CREATE FUNCTION inventory_count_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE m inventory_movement%ROWTYPE; current_balance bigint; current_version bigint;delta bigint;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Count requires read committed' USING ERRCODE='23514';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('inventory:'||NEW.tenant_id::text||':'||NEW.product_id::text,0));
 delta:=NEW.counted::bigint-NEW.expected;
 IF NEW.movement_id IS NOT NULL THEN
 SELECT * INTO STRICT m FROM inventory_movement WHERE (tenant_id,unit_id,id)=(NEW.tenant_id,NEW.unit_id,NEW.movement_id);
 IF m.product_id<>NEW.product_id OR m.kind<>(CASE WHEN delta>0 THEN 'entry' ELSE 'exit' END) OR m.quantity<>abs(delta) OR m.actor_id<>NEW.actor_id OR m.operation_ref<>'stock-count:'||NEW.id::text OR m.reason<>'DEMO-CONTAGEM '||NEW.count_ref THEN
 RAISE EXCEPTION 'Count adjustment mismatch' USING ERRCODE='23514';END IF;
 END IF;
 -- Movement count is a monotonic version: journal rows cannot be deleted or updated by app role.
 SELECT coalesce(sum(CASE WHEN kind IN('entry','cancel_sale') THEN quantity ELSE -quantity END),0),count(*) INTO current_balance,current_version
 FROM inventory_movement WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND product_id=NEW.product_id AND id IS DISTINCT FROM NEW.movement_id;
 IF current_balance<>NEW.expected OR current_version<>NEW.ledger_version THEN RAISE EXCEPTION 'Physical count preview stale' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION inventory_count_movement_complete() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NEW.operation_ref LIKE 'stock-count:%' AND NOT EXISTS(
 SELECT 1 FROM inventory_physical_count c WHERE c.tenant_id=NEW.tenant_id AND c.unit_id=NEW.unit_id AND c.movement_id=NEW.id AND NEW.operation_ref='stock-count:'||c.id::text
 ) THEN RAISE EXCEPTION 'Reserved count movement requires count in same transaction' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION inventory_count_guard(),inventory_count_movement_complete() FROM PUBLIC;
CREATE TRIGGER inventory_count_guard BEFORE INSERT ON inventory_physical_count FOR EACH ROW EXECUTE FUNCTION inventory_count_guard();
CREATE CONSTRAINT TRIGGER inventory_count_movement_complete AFTER INSERT ON inventory_movement DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_count_movement_complete();
CREATE TRIGGER audit_inventory_count AFTER INSERT ON inventory_physical_count FOR EACH ROW EXECUTE FUNCTION audit_write();

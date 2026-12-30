-- Local inventory ledger. No payment, invoice or bank operation is issued.
SET search_path=athlyon,pg_catalog;
CREATE TABLE inventory_product(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),unit_id uuid NOT NULL,
 sku text NOT NULL CHECK(sku=upper(trim(sku)) AND length(sku) BETWEEN 1 AND 60),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 150),
 cost_minor integer NOT NULL CHECK(cost_minor BETWEEN 0 AND 100000000),
 price_minor integer NOT NULL CHECK(price_minor BETWEEN 0 AND 100000000),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,sku),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE TABLE inventory_movement(
 tenant_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),unit_id uuid NOT NULL,
 product_id uuid NOT NULL, operation_ref text NOT NULL CHECK(length(trim(operation_ref)) BETWEEN 1 AND 150),
 kind text NOT NULL CHECK(kind IN('entry','exit','sale','cancel_sale')),
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100000),
 cost_minor integer NOT NULL CHECK(cost_minor BETWEEN 0 AND 100000000),
 price_minor integer NOT NULL CHECK(price_minor BETWEEN 0 AND 100000000),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 reverses_id uuid,
 actor_id uuid NOT NULL DEFAULT ctx_actor(),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,operation_ref),
 UNIQUE(tenant_id,unit_id,reverses_id),
 FOREIGN KEY(tenant_id,unit_id,product_id) REFERENCES inventory_product(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,reverses_id) REFERENCES inventory_movement(tenant_id,unit_id,id),
 CHECK((reverses_id IS NOT NULL)=(kind='cancel_sale'))
);
CREATE INDEX inventory_movement_product ON inventory_movement(tenant_id,unit_id,product_id);
ALTER TABLE inventory_product ENABLE ROW LEVEL SECURITY; ALTER TABLE inventory_product FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_movement ENABLE ROW LEVEL SECURITY; ALTER TABLE inventory_movement FORCE ROW LEVEL SECURITY;
CREATE POLICY inventory_product_read ON inventory_product FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY inventory_product_insert ON inventory_product FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY inventory_movement_read ON inventory_movement FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY inventory_movement_insert ON inventory_movement FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
REVOKE ALL ON inventory_product,inventory_movement FROM PUBLIC;
GRANT SELECT ON inventory_product,inventory_movement TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,sku,name,cost_minor,price_minor) ON inventory_product TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,product_id,operation_ref,kind,quantity,reason,reverses_id,cost_minor,price_minor) ON inventory_movement TO athlyon_app;
-- Immutable append-only journal. Scope and current balance are checked under a
-- product lock; a cancellation references the original sale and copies its exact snapshot.
CREATE FUNCTION inventory_validate_movement() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 DECLARE p inventory_product; v inventory_movement; balance bigint;
 BEGIN
 IF NOT can_unit(NEW.tenant_id,NEW.unit_id,'identity.link') OR NEW.actor_id<>ctx_actor() THEN
 RAISE EXCEPTION 'Inventory owner context required' USING ERRCODE='42501'; END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN
 RAISE EXCEPTION 'Inventory requires read committed' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('inventory:'||NEW.tenant_id::text||':'||NEW.product_id::text,0));
 SELECT * INTO STRICT p FROM inventory_product WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.product_id;
 IF NEW.kind='cancel_sale' THEN
 SELECT * INTO STRICT v FROM inventory_movement WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.reverses_id AND product_id=NEW.product_id AND kind='sale';
 NEW.quantity:=v.quantity;NEW.cost_minor:=v.cost_minor;NEW.price_minor:=v.price_minor;
 ELSE
 NEW.cost_minor:=p.cost_minor;NEW.price_minor:=p.price_minor;
 END IF;
 SELECT coalesce(sum(CASE WHEN kind IN('entry','cancel_sale') THEN quantity ELSE -quantity END),0)
 INTO balance FROM inventory_movement WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND product_id=NEW.product_id;
 IF NEW.kind IN('exit','sale') AND balance<NEW.quantity THEN
 RAISE EXCEPTION 'Insufficient inventory' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END $$;
REVOKE ALL ON FUNCTION inventory_validate_movement() FROM PUBLIC;
CREATE TRIGGER inventory_validate BEFORE INSERT ON inventory_movement FOR EACH ROW EXECUTE FUNCTION inventory_validate_movement();
CREATE TRIGGER audit_inventory_product AFTER INSERT ON inventory_product FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_inventory_movement AFTER INSERT ON inventory_movement FOR EACH ROW EXECUTE FUNCTION audit_write();

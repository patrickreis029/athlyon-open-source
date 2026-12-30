-- Local supplier return: an immutable outbound compensation against a received purchase.
-- No payable, refund, sale, tax, settlement or catalog revaluation.
SET search_path=athlyon,pg_catalog;
CREATE TABLE inventory_purchase_return(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 receipt_id uuid NOT NULL,supplier_id uuid NOT NULL,product_id uuid NOT NULL,movement_id uuid NOT NULL,
 return_ref text NOT NULL CHECK(return_ref ~ '^DEMO-[A-Z0-9_-]{1,70}$'),
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100000),
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,return_ref),UNIQUE(tenant_id,unit_id,movement_id),
 FOREIGN KEY(tenant_id,unit_id,receipt_id) REFERENCES inventory_purchase_receipt(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,supplier_id) REFERENCES inventory_supplier(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,product_id) REFERENCES inventory_product(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,movement_id) REFERENCES inventory_movement(tenant_id,unit_id,id)
);
CREATE INDEX inventory_purchase_return_receipt_idx ON inventory_purchase_return(tenant_id,unit_id,receipt_id,created_at DESC,id DESC);
ALTER TABLE inventory_purchase_return ENABLE ROW LEVEL SECURITY;ALTER TABLE inventory_purchase_return FORCE ROW LEVEL SECURITY;
CREATE POLICY inventory_purchase_return_read ON inventory_purchase_return FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY inventory_purchase_return_insert ON inventory_purchase_return FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
REVOKE ALL ON inventory_purchase_return FROM PUBLIC;
GRANT SELECT ON inventory_purchase_return TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,receipt_id,supplier_id,product_id,movement_id,return_ref,quantity) ON inventory_purchase_return TO athlyon_app;
CREATE FUNCTION inventory_purchase_return_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE p inventory_purchase_receipt%ROWTYPE;m inventory_movement%ROWTYPE;returned bigint;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN
 RAISE EXCEPTION 'Purchase return requires read committed' USING ERRCODE='23514';END IF;
 SELECT * INTO STRICT p FROM inventory_purchase_receipt WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.receipt_id;
 IF p.product_id<>NEW.product_id OR p.supplier_id<>NEW.supplier_id THEN RAISE EXCEPTION 'Return receipt scope mismatch' USING ERRCODE='23514';END IF;
 -- Acquire the same product lock used by stock movements and carts. The movement
 -- has already acquired this lock and checked the current balance; acquiring it
 -- here again also protects direct, authorized relational writes.
 PERFORM pg_advisory_xact_lock(hashtextextended('inventory:'||NEW.tenant_id::text||':'||p.product_id::text,0));
 SELECT * INTO STRICT m FROM inventory_movement WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.movement_id;
 IF m.kind<>'exit' OR m.product_id<>p.product_id OR m.quantity<>NEW.quantity OR m.actor_id<>NEW.actor_id OR m.operation_ref<>('purchase-return:'||NEW.id::text) OR m.reason<>('DEMO-DEVOLUCAO COMPRA '||NEW.return_ref) THEN
 RAISE EXCEPTION 'Return must match exact scoped outbound movement' USING ERRCODE='23514';END IF;
 SELECT coalesce(sum(quantity),0) INTO returned FROM inventory_purchase_return WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND receipt_id=p.id;
 IF returned+NEW.quantity>p.quantity THEN RAISE EXCEPTION 'Return exceeds outstanding receipt' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION inventory_purchase_return_exit_complete() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NEW.operation_ref LIKE 'purchase-return:%' AND NOT EXISTS(
 SELECT 1 FROM inventory_purchase_return r WHERE r.tenant_id=NEW.tenant_id AND r.unit_id=NEW.unit_id AND r.movement_id=NEW.id AND NEW.operation_ref='purchase-return:'||r.id::text
 ) THEN RAISE EXCEPTION 'Reserved return movement requires return line in same transaction' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION inventory_purchase_return_guard(),inventory_purchase_return_exit_complete() FROM PUBLIC;
CREATE TRIGGER inventory_purchase_return_guard BEFORE INSERT ON inventory_purchase_return FOR EACH ROW EXECUTE FUNCTION inventory_purchase_return_guard();
CREATE CONSTRAINT TRIGGER inventory_purchase_return_exit_complete AFTER INSERT ON inventory_movement DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_purchase_return_exit_complete();
CREATE TRIGGER audit_inventory_purchase_return AFTER INSERT ON inventory_purchase_return FOR EACH ROW EXECUTE FUNCTION audit_write();

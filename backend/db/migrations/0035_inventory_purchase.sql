-- Synthetic suppliers and purchase receipts. Financial obligations and catalog valuation remain separate.
SET search_path=athlyon,pg_catalog;
CREATE TABLE inventory_supplier(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 supplier_ref text NOT NULL CHECK(supplier_ref ~ '^DEMO-[A-Z0-9_-]{1,50}$'),
 name text NOT NULL CHECK(name ~ '^Fornecedor Exemplo( |$)' AND length(name) BETWEEN 18 AND 100),
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,supplier_ref),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE TABLE inventory_purchase_receipt(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL,supplier_id uuid NOT NULL,product_id uuid NOT NULL,movement_id uuid NOT NULL,
 receipt_ref text NOT NULL CHECK(receipt_ref ~ '^DEMO-[A-Z0-9_-]{1,70}$'),
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100000),
 acquisition_unit_minor integer NOT NULL CHECK(acquisition_unit_minor BETWEEN 0 AND 100000000),
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,receipt_ref),UNIQUE(tenant_id,unit_id,movement_id),
 FOREIGN KEY(tenant_id,unit_id,supplier_id) REFERENCES inventory_supplier(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,product_id) REFERENCES inventory_product(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,movement_id) REFERENCES inventory_movement(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,company_id) REFERENCES company(tenant_id,id)
);
CREATE INDEX inventory_supplier_recency_idx ON inventory_supplier(tenant_id,unit_id,created_at DESC,id DESC);
CREATE INDEX inventory_purchase_recency_idx ON inventory_purchase_receipt(tenant_id,unit_id,created_at DESC,id DESC);
CREATE INDEX inventory_purchase_supplier_idx ON inventory_purchase_receipt(tenant_id,unit_id,supplier_id,created_at DESC);
CREATE INDEX inventory_purchase_product_idx ON inventory_purchase_receipt(tenant_id,unit_id,product_id,created_at DESC);
ALTER TABLE inventory_supplier ENABLE ROW LEVEL SECURITY;ALTER TABLE inventory_supplier FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_purchase_receipt ENABLE ROW LEVEL SECURITY;ALTER TABLE inventory_purchase_receipt FORCE ROW LEVEL SECURITY;
CREATE POLICY inventory_supplier_read ON inventory_supplier FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY inventory_supplier_insert ON inventory_supplier FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
CREATE POLICY inventory_purchase_read ON inventory_purchase_receipt FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY inventory_purchase_insert ON inventory_purchase_receipt FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
REVOKE ALL ON inventory_supplier,inventory_purchase_receipt FROM PUBLIC;
GRANT SELECT ON inventory_supplier,inventory_purchase_receipt TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,supplier_ref,name) ON inventory_supplier TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,company_id,supplier_id,product_id,movement_id,receipt_ref,quantity,acquisition_unit_minor) ON inventory_purchase_receipt TO athlyon_app;
CREATE FUNCTION inventory_purchase_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE m inventory_movement%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM unit u WHERE u.tenant_id=NEW.tenant_id AND u.id=NEW.unit_id AND u.company_id=NEW.company_id) THEN
 RAISE EXCEPTION 'Purchase company inconsistent' USING ERRCODE='23514';END IF;
 SELECT * INTO STRICT m FROM inventory_movement WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.movement_id;
 IF m.kind<>'entry' OR m.product_id<>NEW.product_id OR m.quantity<>NEW.quantity OR m.actor_id<>NEW.actor_id OR m.operation_ref<>('purchase:'||NEW.id::text) OR m.reason<>('DEMO-ENTRADA COMPRA '||NEW.receipt_ref) THEN
 RAISE EXCEPTION 'Purchase must match exact scoped stock entry' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION inventory_purchase_entry_complete() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NEW.operation_ref LIKE 'purchase:%' AND NOT EXISTS(
 SELECT 1 FROM inventory_purchase_receipt p WHERE p.tenant_id=NEW.tenant_id AND p.unit_id=NEW.unit_id AND p.movement_id=NEW.id AND NEW.operation_ref='purchase:'||p.id::text
 ) THEN RAISE EXCEPTION 'Reserved purchase movement requires receipt in same transaction' USING ERRCODE='23514';END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION inventory_purchase_guard(),inventory_purchase_entry_complete() FROM PUBLIC;
CREATE TRIGGER inventory_purchase_guard BEFORE INSERT ON inventory_purchase_receipt FOR EACH ROW EXECUTE FUNCTION inventory_purchase_guard();
CREATE CONSTRAINT TRIGGER inventory_purchase_entry_complete AFTER INSERT ON inventory_movement DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_purchase_entry_complete();
CREATE TRIGGER audit_inventory_supplier AFTER INSERT ON inventory_supplier FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_inventory_purchase AFTER INSERT ON inventory_purchase_receipt FOR EACH ROW EXECUTE FUNCTION audit_write();

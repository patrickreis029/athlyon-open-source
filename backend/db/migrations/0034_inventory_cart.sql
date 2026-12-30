-- Local multi-line cart extends the existing append-only inventory ledger.
-- A cart is not a payment, invoice, fiscal document, or settled revenue.
SET search_path=athlyon,pg_catalog;
CREATE TABLE inventory_cart(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL,cart_ref text NOT NULL CHECK(cart_ref ~ '^DEMO-[A-Z0-9_-]{1,70}$'),
 reason text NOT NULL CHECK(reason ~ '^DEMO-[A-Z0-9_ -]{1,120}$'),
 expected_lines smallint NOT NULL CHECK(expected_lines BETWEEN 1 AND 20),
 actor_id uuid NOT NULL DEFAULT ctx_actor(),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,cart_ref),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 FOREIGN KEY(tenant_id,company_id) REFERENCES company(tenant_id,id)
);
CREATE TABLE inventory_cart_line(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 cart_id uuid NOT NULL,line_no smallint NOT NULL CHECK(line_no BETWEEN 1 AND 20),
 product_id uuid NOT NULL,movement_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,cart_id,line_no),
 UNIQUE(tenant_id,unit_id,cart_id,product_id),UNIQUE(tenant_id,unit_id,movement_id),
 FOREIGN KEY(tenant_id,unit_id,cart_id) REFERENCES inventory_cart(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,product_id) REFERENCES inventory_product(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,movement_id) REFERENCES inventory_movement(tenant_id,unit_id,id)
);
ALTER TABLE inventory_cart ENABLE ROW LEVEL SECURITY;ALTER TABLE inventory_cart FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_cart_line ENABLE ROW LEVEL SECURITY;ALTER TABLE inventory_cart_line FORCE ROW LEVEL SECURITY;
CREATE POLICY inventory_cart_read ON inventory_cart FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY inventory_cart_insert ON inventory_cart FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
CREATE POLICY inventory_cart_line_read ON inventory_cart_line FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY inventory_cart_line_insert ON inventory_cart_line FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
REVOKE ALL ON inventory_cart,inventory_cart_line FROM PUBLIC;
GRANT SELECT ON inventory_cart,inventory_cart_line TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,company_id,cart_ref,reason,expected_lines) ON inventory_cart TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,cart_id,line_no,product_id,movement_id) ON inventory_cart_line TO athlyon_app;
CREATE FUNCTION inventory_cart_header_check() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NOT can_unit(NEW.tenant_id,NEW.unit_id,'identity.link') OR NEW.actor_id<>ctx_actor() OR NOT EXISTS(
  SELECT 1 FROM unit u WHERE u.tenant_id=NEW.tenant_id AND u.id=NEW.unit_id AND u.company_id=NEW.company_id
 ) THEN RAISE EXCEPTION 'Cart unit/company unavailable' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION inventory_cart_line_check() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE h inventory_cart;m inventory_movement;
BEGIN
 SELECT * INTO STRICT h FROM inventory_cart WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.cart_id;
 SELECT * INTO STRICT m FROM inventory_movement WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.movement_id;
 IF h.actor_id<>ctx_actor() OR m.actor_id<>h.actor_id OR m.kind<>'sale' OR m.product_id<>NEW.product_id
 OR NEW.line_no>h.expected_lines OR m.operation_ref<>('cart:'||h.id::text||':'||NEW.line_no::text) OR m.reason<>h.reason THEN
  RAISE EXCEPTION 'Cart line must match exact scoped sale movement' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION inventory_cart_complete() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF (SELECT count(*) FROM inventory_cart_line WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND cart_id=NEW.id)<>NEW.expected_lines THEN
  RAISE EXCEPTION 'Cart must record every expected line in the same transaction' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION inventory_cart_header_check(),inventory_cart_line_check(),inventory_cart_complete() FROM PUBLIC;
CREATE TRIGGER inventory_cart_header_check BEFORE INSERT ON inventory_cart FOR EACH ROW EXECUTE FUNCTION inventory_cart_header_check();
CREATE TRIGGER inventory_cart_line_check BEFORE INSERT ON inventory_cart_line FOR EACH ROW EXECUTE FUNCTION inventory_cart_line_check();
CREATE CONSTRAINT TRIGGER inventory_cart_complete AFTER INSERT ON inventory_cart DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_cart_complete();
CREATE TRIGGER audit_inventory_cart AFTER INSERT ON inventory_cart FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_inventory_cart_line AFTER INSERT ON inventory_cart_line FOR EACH ROW EXECUTE FUNCTION audit_write();

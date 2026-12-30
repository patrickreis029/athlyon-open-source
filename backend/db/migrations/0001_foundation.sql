-- Athlyon Fase 6 — candidate relational migration, validated locally only.
-- No browser/client access to private schema. Trusted backend context required.
-- Online deployment and real Auth require separate review and authorization.
CREATE ROLE athlyon_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE athlyon_domain NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE athlyon_audit_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE athlyon_link_writer NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA athlyon;
REVOKE ALL ON SCHEMA athlyon FROM PUBLIC;
GRANT USAGE ON SCHEMA athlyon TO athlyon_app, athlyon_domain, athlyon_audit_writer, athlyon_link_writer;
SET search_path = athlyon, pg_catalog;

CREATE TABLE tenant (
  id uuid PRIMARY KEY, name text NOT NULL CHECK (length(trim(name)) > 0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE company (
  tenant_id uuid REFERENCES tenant(id), id uuid NOT NULL, legal_name text NOT NULL,
  cnpj text NOT NULL CHECK(cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$'), created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,cnpj)
);
-- CNPJ format (including new alphanumeric form), not check-digit validation.
CREATE TABLE unit (
  tenant_id uuid NOT NULL, id uuid NOT NULL, company_id uuid NOT NULL, name text NOT NULL, timezone text NOT NULL DEFAULT 'America/Sao_Paulo', created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,company_id) REFERENCES company(tenant_id,id)
);
CREATE TABLE principal (
  id uuid PRIMARY KEY, auth_subject uuid NOT NULL UNIQUE, enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE membership (
  tenant_id uuid REFERENCES tenant(id), id uuid NOT NULL, principal_id uuid NOT NULL REFERENCES principal(id),
  unit_id uuid NULL, role_name text NOT NULL CHECK(role_name IN ('owner','manager','reception','finance','auditor')),
  enabled boolean NOT NULL DEFAULT true,
  CHECK(role_name <> 'owner' OR unit_id IS NULL),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE UNIQUE INDEX membership_tenant_role ON membership(tenant_id,principal_id,role_name) WHERE unit_id IS NULL;
CREATE UNIQUE INDEX membership_unit_role ON membership(tenant_id,principal_id,unit_id,role_name) WHERE unit_id IS NOT NULL;
CREATE INDEX membership_actor_lookup ON membership(tenant_id,principal_id) WHERE enabled;
CREATE INDEX membership_by_unit ON membership(tenant_id,unit_id);
CREATE INDEX unit_by_company ON unit(tenant_id,company_id);

CREATE TABLE student (
  tenant_id uuid NOT NULL, id uuid NOT NULL, home_unit_id uuid NOT NULL,
  display_name text NOT NULL CHECK(length(trim(display_name)) BETWEEN 1 AND 200),
  member_ref text NOT NULL DEFAULT ('MEM-' || gen_random_uuid()::text) CHECK(length(trim(member_ref)) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'registered' CHECK(status IN ('registered','inactive')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,member_ref),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,home_unit_id) REFERENCES unit(tenant_id,id)
);
CREATE TABLE student_unit (
  tenant_id uuid NOT NULL, student_id uuid NOT NULL, unit_id uuid NOT NULL,
  PRIMARY KEY(tenant_id,student_id,unit_id),
  FOREIGN KEY(tenant_id,student_id) REFERENCES student(tenant_id,id),
  FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE INDEX student_unit_lookup ON student_unit(tenant_id,unit_id,student_id);
CREATE INDEX student_home ON student(tenant_id,home_unit_id);
CREATE TABLE plan (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL,
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200), amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 9007199254740991),
  currency char(3) NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','retired')),
  period text NOT NULL DEFAULT 'monthly' CHECK(period IN ('monthly','quarterly','semiannual','annual','daily','pack','custom')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id),
  FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
-- Same student identity can be linked to another unit. Network-wide plans and
-- shared entitlement rules are intentionally beyond this small spike.
CREATE TABLE enrollment (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, student_id uuid NOT NULL, plan_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending_contract' CHECK(status IN ('draft','pending_contract','pending_payment','active','frozen','cancelled','expired')),
  plan_version integer NOT NULL CHECK(plan_version>0),
  amount_minor_snapshot bigint NOT NULL CHECK(amount_minor_snapshot BETWEEN 0 AND 9007199254740991),
  period_snapshot text NOT NULL CHECK(period_snapshot IN ('monthly','quarterly','semiannual','annual','daily','pack','custom')),
  starts_on date NOT NULL DEFAULT CURRENT_DATE, ends_on date NULL CHECK(ends_on IS NULL OR ends_on>=starts_on),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id),
  FOREIGN KEY(tenant_id,student_id,unit_id) REFERENCES student_unit(tenant_id,student_id,unit_id),
  FOREIGN KEY(tenant_id,unit_id,plan_id) REFERENCES plan(tenant_id,unit_id,id)
);
CREATE INDEX enrollment_by_student ON enrollment(tenant_id,student_id,unit_id);
CREATE INDEX enrollment_by_plan ON enrollment(tenant_id,unit_id,plan_id);
CREATE TABLE contract (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, enrollment_id uuid NOT NULL,
  template_version integer NOT NULL DEFAULT 1 CHECK(template_version>0),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','signed','terminated')),
  signed_at timestamptz, acceptance_ref text CHECK(acceptance_ref IS NULL OR length(trim(acceptance_ref)) BETWEEN 1 AND 200), PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,enrollment_id,template_version),
  CHECK(status<>'signed' OR (signed_at IS NOT NULL AND acceptance_ref IS NOT NULL)), CHECK(status<>'pending' OR (signed_at IS NULL AND acceptance_ref IS NULL)),
  FOREIGN KEY(tenant_id,unit_id,enrollment_id) REFERENCES enrollment(tenant_id,unit_id,id)
);
CREATE INDEX contract_by_enrollment ON contract(tenant_id,unit_id,enrollment_id);
CREATE TABLE invoice (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, enrollment_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 9007199254740991), currency char(3) NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
  due_on date NOT NULL, cycle_key text NOT NULL CHECK(length(cycle_key)>0),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','overdue','partial','paid','cancelled','refunded')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,enrollment_id,cycle_key), UNIQUE(tenant_id,unit_id,enrollment_id,id), UNIQUE(tenant_id,unit_id,id),
  FOREIGN KEY(tenant_id,unit_id,enrollment_id) REFERENCES enrollment(tenant_id,unit_id,id)
);
CREATE INDEX invoice_by_enrollment ON invoice(tenant_id,unit_id,enrollment_id);
CREATE TABLE entitlement (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, enrollment_id uuid NOT NULL,
  invoice_id uuid NOT NULL, valid_from timestamptz NOT NULL, valid_until timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','revoked')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,invoice_id),
  PRIMARY KEY(tenant_id,id), CHECK(valid_until>valid_from),
  FOREIGN KEY(tenant_id,unit_id,enrollment_id,invoice_id) REFERENCES invoice(tenant_id,unit_id,enrollment_id,id)
);
CREATE INDEX entitlement_invoice ON entitlement(tenant_id,unit_id,enrollment_id,invoice_id);
CREATE TABLE payment (
  tenant_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, invoice_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 9007199254740991), currency char(3) NOT NULL DEFAULT 'BRL' CHECK(currency='BRL'),
  merchant_account_ref text NOT NULL CHECK(length(trim(merchant_account_ref)) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','unknown','confirmed','declined','refunded','disputed')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,invoice_id), FOREIGN KEY(tenant_id,unit_id,invoice_id) REFERENCES invoice(tenant_id,unit_id,id)
);
CREATE INDEX payment_invoice ON payment(tenant_id,unit_id,invoice_id);
CREATE TABLE payment_event (
  tenant_id uuid NOT NULL, unit_id uuid NOT NULL, invoice_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id text NOT NULL CHECK(length(trim(event_id)) BETWEEN 1 AND 200),
  type text NOT NULL CHECK(type IN ('pending','confirmed','refund')),
  amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 9007199254740991),
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,event_id), UNIQUE(tenant_id,id),
  FOREIGN KEY(tenant_id,unit_id,invoice_id) REFERENCES invoice(tenant_id,unit_id,id)
);
CREATE INDEX payment_event_invoice ON payment_event(tenant_id,unit_id,invoice_id);
CREATE TABLE api_idempotency (
  tenant_id uuid NOT NULL REFERENCES tenant(id), unit_id uuid NOT NULL, principal_id uuid NOT NULL REFERENCES principal(id),
  operation text NOT NULL CHECK(length(trim(operation)) BETWEEN 1 AND 160),
  idempotency_key text NOT NULL CHECK(length(trim(idempotency_key)) BETWEEN 1 AND 200),
  request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  response_status integer CHECK(response_status BETWEEN 100 AND 599),
  response_body jsonb, created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now()+interval '72 hours'),
  PRIMARY KEY(tenant_id,unit_id,principal_id,operation,idempotency_key),
  FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
  CHECK((response_status IS NULL)=(response_body IS NULL))
);
CREATE TABLE audit_event (
  tenant_id uuid NOT NULL REFERENCES tenant(id), id bigint GENERATED ALWAYS AS IDENTITY,
  unit_id uuid NOT NULL, principal_id uuid REFERENCES principal(id),
  entity text NOT NULL, entity_id uuid NOT NULL,
  action text NOT NULL CHECK(action IN ('INSERT','UPDATE','DELETE')),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE INDEX audit_by_unit ON audit_event(tenant_id,unit_id,occurred_at);


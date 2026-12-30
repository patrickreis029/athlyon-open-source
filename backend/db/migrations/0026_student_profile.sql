-- Synthetic-only extension; core student identity and contractual facts remain distinct.
CREATE TABLE student_profile (
 tenant_id uuid NOT NULL, unit_id uuid NOT NULL, id uuid NOT NULL,
 preferred_name text CHECK(preferred_name ~ '^DEMO-[A-Z0-9_ -]{1,80}$'),
 email text CHECK(email ~ '^demo-[a-z0-9_-]{1,50}@example\.invalid$'),
 phone text CHECK(phone ~ '^DEMO-[A-Z0-9_-]{1,40}$'),
 birth_date date CHECK(birth_date BETWEEN DATE '1900-01-01' AND CURRENT_DATE),
 document_ref text CHECK(document_ref ~ '^DEMO-[A-Z0-9_-]{1,50}$'),
 address text CHECK(address ~ '^DEMO-[A-Z0-9_ -]{1,80}$'),
 emergency_name text CHECK(emergency_name ~ '^DEMO-[A-Z0-9_ -]{1,80}$'),
 emergency_phone text CHECK(emergency_phone ~ '^DEMO-[A-Z0-9_-]{1,40}$'),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,unit_id,id),FOREIGN KEY(tenant_id,id,unit_id) REFERENCES student_unit(tenant_id,student_id,unit_id),FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),
 CHECK((emergency_name IS NULL)=(emergency_phone IS NULL))
);
CREATE UNIQUE INDEX student_profile_document_scope ON student_profile(tenant_id,unit_id,document_ref) WHERE document_ref IS NOT NULL;
CREATE TABLE student_relation (
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),student_id uuid NOT NULL,related_student_id uuid NOT NULL,
 role text NOT NULL CHECK(role IN ('legal_guardian','financial_guardian','dependent')),
 starts_on date NOT NULL,ends_on date,revoked_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,student_id,unit_id) REFERENCES student_unit(tenant_id,student_id,unit_id),
 FOREIGN KEY(tenant_id,related_student_id,unit_id) REFERENCES student_unit(tenant_id,student_id,unit_id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id),CHECK(student_id<>related_student_id),CHECK(ends_on IS NULL OR ends_on>=starts_on)
);
CREATE UNIQUE INDEX student_relation_open_pair ON student_relation(tenant_id,unit_id,student_id,related_student_id,role) WHERE revoked_at IS NULL;
CREATE INDEX student_relation_subject ON student_relation(tenant_id,unit_id,student_id);
CREATE INDEX student_relation_related ON student_relation(tenant_id,unit_id,related_student_id);
ALTER TABLE student_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_profile FORCE ROW LEVEL SECURITY;
ALTER TABLE student_relation ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_relation FORCE ROW LEVEL SECURITY;
CREATE POLICY student_profile_scope ON student_profile FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'student.write')) WITH CHECK(can_unit(tenant_id,unit_id,'student.write'));
CREATE POLICY student_relation_scope ON student_relation FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
REVOKE ALL ON student_profile,student_relation FROM PUBLIC;
GRANT SELECT ON student_profile,student_relation TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,preferred_name,email,phone,birth_date,document_ref,address,emergency_name,emergency_phone),UPDATE(preferred_name,email,phone,birth_date,document_ref,address,emergency_name,emergency_phone) ON student_profile TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,student_id,related_student_id,role,starts_on,ends_on),UPDATE(revoked_at) ON student_relation TO athlyon_app;
CREATE FUNCTION student_profile_change() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF TG_OP='UPDATE' THEN NEW.version:=OLD.version+1;NEW.updated_at:=now();END IF;
 IF NOT EXISTS(SELECT 1 FROM student s WHERE s.tenant_id=NEW.tenant_id AND s.id=NEW.id AND s.home_unit_id=NEW.unit_id AND s.status='registered') THEN RAISE EXCEPTION 'Profile requires active scoped student' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER student_profile_guard BEFORE INSERT OR UPDATE ON student_profile FOR EACH ROW EXECUTE FUNCTION student_profile_change();
CREATE FUNCTION student_relation_change() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL THEN RAISE EXCEPTION 'Invalid relation revocation' USING ERRCODE='23514';END IF;
  NEW.revoked_at:=now();
 ELSE
  IF (SELECT count(*) FROM student s WHERE s.tenant_id=NEW.tenant_id AND s.id IN(NEW.student_id,NEW.related_student_id) AND s.home_unit_id=NEW.unit_id AND s.status='registered')<>2 THEN RAISE EXCEPTION 'Relation requires active scoped students' USING ERRCODE='23514';END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER student_relation_guard BEFORE INSERT OR UPDATE ON student_relation FOR EACH ROW EXECUTE FUNCTION student_relation_change();
REVOKE ALL ON FUNCTION student_profile_change(),student_relation_change() FROM PUBLIC;
CREATE TRIGGER audit_student_profile AFTER INSERT OR UPDATE ON student_profile FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_student_relation AFTER INSERT OR UPDATE ON student_relation FOR EACH ROW EXECUTE FUNCTION audit_write();

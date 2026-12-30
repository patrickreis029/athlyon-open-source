-- Local synthetic contact governance. No dispatch, message payload, provider credentials or actual consent.
SET search_path=athlyon,pg_catalog;
CREATE TABLE crm_contact_profile(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,
 email text CHECK(email ~ '^demo-[a-z0-9_-]{1,50}@example[.]invalid$'),
 phone text CHECK(phone ~ '^DEMO-[A-Z0-9_-]{1,40}$'),
 owner_membership_id uuid,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 generation integer NOT NULL DEFAULT 1 CHECK(generation>0),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,id) REFERENCES crm_lead(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,owner_membership_id) REFERENCES membership(tenant_id,id)
);
CREATE TABLE crm_contact_event(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 lead_id uuid NOT NULL,generation integer NOT NULL,
 ordinal bigint GENERATED ALWAYS AS IDENTITY,
 channel text NOT NULL CHECK(channel IN('email','phone')),
 kind text NOT NULL CHECK(kind IN('opt_in','opt_out','attempt','inbound_return','follow_up')),
 outcome text CHECK(outcome IN('no_answer','answered','requested_contact','declined')),
 due_at timestamptz,
 actor_id uuid NOT NULL DEFAULT ctx_actor() REFERENCES principal(id),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,unit_id,lead_id) REFERENCES crm_contact_profile(tenant_id,unit_id,id),
 CHECK((kind='follow_up')=(due_at IS NOT NULL)),
 CHECK((kind IN('attempt','inbound_return'))=(outcome IS NOT NULL))
);
CREATE INDEX crm_contact_events_latest ON crm_contact_event(tenant_id,unit_id,lead_id,channel,generation,ordinal DESC);
CREATE INDEX crm_contact_assignment ON crm_contact_profile(tenant_id,unit_id,owner_membership_id);
ALTER TABLE crm_contact_profile ENABLE ROW LEVEL SECURITY;ALTER TABLE crm_contact_profile FORCE ROW LEVEL SECURITY;
ALTER TABLE crm_contact_event ENABLE ROW LEVEL SECURITY;ALTER TABLE crm_contact_event FORCE ROW LEVEL SECURITY;
CREATE POLICY crm_contact_profile_scope ON crm_contact_profile FOR ALL TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY crm_contact_event_read ON crm_contact_event FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY crm_contact_event_write ON crm_contact_event FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'identity.link') AND actor_id=ctx_actor());
REVOKE ALL ON crm_contact_profile,crm_contact_event FROM PUBLIC;
GRANT SELECT ON crm_contact_profile,crm_contact_event TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,email,phone,owner_membership_id),UPDATE(email,phone,owner_membership_id) ON crm_contact_profile TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,lead_id,generation,channel,kind,outcome,due_at) ON crm_contact_event TO athlyon_app;
GRANT USAGE ON SEQUENCE crm_contact_event_ordinal_seq TO athlyon_app;
CREATE FUNCTION crm_contact_profile_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NEW.owner_membership_id IS NOT NULL AND (TG_OP='INSERT' OR NEW.owner_membership_id IS DISTINCT FROM OLD.owner_membership_id) AND NOT EXISTS(
 SELECT 1 FROM membership m WHERE m.tenant_id=NEW.tenant_id AND m.id=NEW.owner_membership_id AND m.enabled AND (m.unit_id=NEW.unit_id OR (m.unit_id IS NULL AND m.role_name='owner')) AND m.role_name IN('owner','manager','reception')) THEN
 RAISE EXCEPTION 'Unassigned or ineligible responsible membership' USING ERRCODE='23514';END IF;
 IF TG_OP='UPDATE' THEN
 NEW.version:=OLD.version+1;NEW.updated_at:=now();
 IF NEW.email IS DISTINCT FROM OLD.email OR NEW.phone IS DISTINCT FROM OLD.phone THEN NEW.generation:=OLD.generation+1;END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_contact_profile_guard BEFORE INSERT OR UPDATE ON crm_contact_profile FOR EACH ROW EXECUTE FUNCTION crm_contact_profile_guard();
CREATE FUNCTION crm_contact_event_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE p crm_contact_profile%ROWTYPE;latest text;
BEGIN
 SELECT * INTO p FROM crm_contact_profile WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.lead_id FOR UPDATE;
 IF NOT FOUND OR NEW.generation<>p.generation THEN RAISE EXCEPTION 'Contact revision unavailable' USING ERRCODE='23514'; END IF;
 IF NEW.kind<>'opt_out' AND (CASE WHEN NEW.channel='email' THEN p.email ELSE p.phone END) IS NULL THEN RAISE EXCEPTION 'Channel unavailable' USING ERRCODE='23514'; END IF;
 IF NEW.kind IN('attempt','follow_up') THEN
  SELECT kind INTO latest FROM crm_contact_event WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND lead_id=NEW.lead_id AND generation=p.generation AND channel=NEW.channel AND kind IN('opt_in','opt_out') ORDER BY ordinal DESC LIMIT 1;
  IF latest IS DISTINCT FROM 'opt_in' THEN RAISE EXCEPTION 'Contact preference not opted in' USING ERRCODE='23514';END IF;
 END IF;
 IF NEW.kind='follow_up' AND (NEW.due_at<=now() OR NEW.due_at>now()+interval '366 days') THEN RAISE EXCEPTION 'Follow-up time invalid' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER crm_contact_event_guard BEFORE INSERT ON crm_contact_event FOR EACH ROW EXECUTE FUNCTION crm_contact_event_guard();
REVOKE ALL ON FUNCTION crm_contact_profile_guard(),crm_contact_event_guard() FROM PUBLIC;
CREATE TRIGGER audit_crm_contact_profile AFTER INSERT OR UPDATE ON crm_contact_profile FOR EACH ROW EXECUTE FUNCTION audit_write();
CREATE TRIGGER audit_crm_contact_event AFTER INSERT ON crm_contact_event FOR EACH ROW EXECUTE FUNCTION audit_write();

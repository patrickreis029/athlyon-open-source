-- Local synthetic class reservation; never physical access or partner check-in.
SET search_path=athlyon,pg_catalog;
CREATE TABLE agenda_modality(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,name),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id));
CREATE TABLE agenda_room(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 1000),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,name),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id));
CREATE TABLE agenda_class(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 modality_id uuid NOT NULL,room_id uuid NOT NULL,capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),UNIQUE(tenant_id,unit_id,name),
 FOREIGN KEY(tenant_id,unit_id,modality_id) REFERENCES agenda_modality(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,room_id) REFERENCES agenda_room(tenant_id,unit_id,id));
CREATE TABLE agenda_session(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,class_id uuid NOT NULL,room_id uuid NOT NULL,
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 1000),starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'scheduled' CHECK(status IN('scheduled','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,id),
 CHECK(ends_at>starts_at AND ends_at<=starts_at+interval '24 hours'),
 FOREIGN KEY(tenant_id,unit_id,class_id) REFERENCES agenda_class(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,unit_id,room_id) REFERENCES agenda_room(tenant_id,unit_id,id));
CREATE INDEX agenda_session_calendar ON agenda_session(tenant_id,unit_id,starts_at,id);
CREATE TABLE agenda_reservation(
 tenant_id uuid NOT NULL,unit_id uuid NOT NULL,id uuid NOT NULL,session_id uuid NOT NULL,student_id uuid NOT NULL,
 state text NOT NULL DEFAULT 'waiting' CHECK(state IN('booked','waiting','cancelled')),
 attendance text NOT NULL DEFAULT 'unrecorded' CHECK(attendance IN('unrecorded','present','absent')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), attendance_at timestamptz,
 PRIMARY KEY(tenant_id,id),FOREIGN KEY(tenant_id,unit_id,session_id) REFERENCES agenda_session(tenant_id,unit_id,id),
 FOREIGN KEY(tenant_id,student_id,unit_id) REFERENCES student_unit(tenant_id,student_id,unit_id),
 CHECK((attendance='unrecorded')=(attendance_at IS NULL)),CHECK(state='booked' OR attendance='unrecorded'));
CREATE UNIQUE INDEX agenda_one_active_reservation ON agenda_reservation(tenant_id,unit_id,session_id,student_id) WHERE state<>'cancelled';
CREATE INDEX agenda_reservation_queue ON agenda_reservation(tenant_id,unit_id,session_id,state,created_at,id);

-- Unit-level transaction lock makes room/capacity, waitlist and concurrent
-- booking changes atomic in READ COMMITTED. A later PostgreSQL multi-session
-- load test is required; PGlite serialization alone is not production proof.
CREATE FUNCTION agenda_lock(t uuid,u uuid) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Agenda requires read committed' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('agenda:'||t::text||':'||u::text,0));
END $$;
REVOKE ALL ON FUNCTION agenda_lock(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION agenda_lock(uuid,uuid) TO athlyon_app;

DO $$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['agenda_modality','agenda_room','agenda_class','agenda_session','agenda_reservation'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tab);
 EXECUTE format('CREATE POLICY agenda_read ON %I FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,''read''))',tab);
 EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',tab);
 EXECUTE format('GRANT SELECT ON %I TO athlyon_app',tab);
 EXECUTE format('CREATE TRIGGER agenda_audit AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION audit_write()',tab);
 END LOOP;
 FOREACH tab IN ARRAY ARRAY['agenda_modality','agenda_room','agenda_class','agenda_session'] LOOP
 EXECUTE format('CREATE POLICY agenda_owner_insert ON %I FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,''identity.link''))',tab);
 END LOOP;
END $$;
CREATE POLICY agenda_session_cancel ON agenda_session FOR UPDATE TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
CREATE POLICY agenda_reservation_insert ON agenda_reservation FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,'enrollment.write'));
CREATE POLICY agenda_reservation_update ON agenda_reservation FOR UPDATE TO athlyon_app USING(can_unit(tenant_id,unit_id,'enrollment.write')) WITH CHECK(can_unit(tenant_id,unit_id,'enrollment.write'));
GRANT INSERT(tenant_id,unit_id,id,name) ON agenda_modality TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,name,capacity) ON agenda_room TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,name,modality_id,room_id,capacity) ON agenda_class TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,class_id,starts_at,ends_at),UPDATE(status) ON agenda_session TO athlyon_app;
GRANT INSERT(tenant_id,unit_id,id,session_id,student_id),UPDATE(state,attendance) ON agenda_reservation TO athlyon_app;

CREATE FUNCTION agenda_class_validate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE cap integer;
BEGIN
 SELECT capacity INTO STRICT cap FROM agenda_room WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.room_id;
 IF NEW.capacity>cap THEN RAISE EXCEPTION 'Class capacity exceeds room' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER agenda_class_guard BEFORE INSERT ON agenda_class FOR EACH ROW EXECUTE FUNCTION agenda_class_validate();

CREATE FUNCTION agenda_session_validate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE c record;
BEGIN
 PERFORM agenda_lock(NEW.tenant_id,NEW.unit_id);
 IF TG_OP='INSERT' THEN
 SELECT room_id,capacity INTO STRICT c FROM agenda_class WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.class_id;
 NEW.room_id:=c.room_id;NEW.capacity:=c.capacity;
 IF NEW.starts_at<=clock_timestamp() THEN RAISE EXCEPTION 'Session must start in future' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM agenda_session s WHERE s.tenant_id=NEW.tenant_id AND s.unit_id=NEW.unit_id AND s.room_id=NEW.room_id AND s.status='scheduled' AND s.starts_at<NEW.ends_at AND NEW.starts_at<s.ends_at)
 THEN RAISE EXCEPTION 'Room session overlaps' USING ERRCODE='23514'; END IF;
 ELSE
 IF OLD.status<>'scheduled' OR NEW.status<>'cancelled' OR OLD.starts_at<=clock_timestamp() THEN RAISE EXCEPTION 'Session cancellation unavailable' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER agenda_session_guard BEFORE INSERT OR UPDATE ON agenda_session FOR EACH ROW EXECUTE FUNCTION agenda_session_validate();

CREATE FUNCTION agenda_student_available(t uuid,u uuid,student uuid,session uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
 SELECT EXISTS(SELECT 1 FROM student s JOIN student_unit su ON su.tenant_id=s.tenant_id AND su.student_id=s.id
 WHERE s.tenant_id=t AND su.unit_id=u AND s.id=student AND s.status='registered')
 AND NOT EXISTS(SELECT 1 FROM agenda_reservation r JOIN agenda_session a ON (a.tenant_id,a.unit_id,a.id)=(r.tenant_id,r.unit_id,r.session_id)
 JOIN agenda_session b ON (b.tenant_id,b.unit_id,b.id)=(t,u,session)
 WHERE r.tenant_id=t AND r.unit_id=u AND r.student_id=student AND r.state='booked' AND r.session_id<>session
 AND a.status='scheduled' AND a.starts_at<b.ends_at AND b.starts_at<a.ends_at)
$$;
REVOKE ALL ON FUNCTION agenda_student_available(uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION agenda_student_available(uuid,uuid,uuid,uuid) TO athlyon_app;

CREATE FUNCTION agenda_reservation_validate() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE s record; used_count bigint; first_wait uuid;
BEGIN
 PERFORM agenda_lock(NEW.tenant_id,NEW.unit_id);
 SELECT * INTO STRICT s FROM agenda_session WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.session_id;
 IF TG_OP='INSERT' THEN
 IF s.status<>'scheduled' OR s.starts_at<=clock_timestamp() OR NOT agenda_student_available(NEW.tenant_id,NEW.unit_id,NEW.student_id,NEW.session_id) THEN
 RAISE EXCEPTION 'Reservation unavailable for fixture student' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO used_count FROM agenda_reservation WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND session_id=NEW.session_id AND state='booked';
 IF used_count<s.capacity AND NOT EXISTS(SELECT 1 FROM agenda_reservation r WHERE r.tenant_id=NEW.tenant_id AND r.unit_id=NEW.unit_id AND r.session_id=NEW.session_id AND r.state='waiting' AND agenda_student_available(r.tenant_id,r.unit_id,r.student_id,r.session_id)) THEN NEW.state:='booked'; ELSE NEW.state:='waiting'; END IF;
 ELSE
 IF OLD.state='cancelled' THEN RAISE EXCEPTION 'Cancelled reservation terminal' USING ERRCODE='23514'; END IF;
 IF NEW.state='cancelled' AND OLD.state<>NEW.state THEN
 IF OLD.attendance<>'unrecorded' OR (s.status<>'cancelled' AND s.starts_at<=clock_timestamp()) THEN RAISE EXCEPTION 'Cancellation unavailable' USING ERRCODE='23514'; END IF;
 ELSIF OLD.state='waiting' AND NEW.state='booked' THEN
 IF s.status<>'scheduled' OR s.starts_at<=clock_timestamp() THEN RAISE EXCEPTION 'Promotion unavailable' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO used_count FROM agenda_reservation WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND session_id=NEW.session_id AND state='booked';
 SELECT r.id INTO first_wait FROM agenda_reservation r WHERE r.tenant_id=NEW.tenant_id AND r.unit_id=NEW.unit_id AND r.session_id=NEW.session_id AND r.state='waiting' AND agenda_student_available(r.tenant_id,r.unit_id,r.student_id,r.session_id) ORDER BY r.created_at,r.id LIMIT 1;
 IF used_count>=s.capacity OR first_wait IS DISTINCT FROM NEW.id THEN RAISE EXCEPTION 'Waitlist priority or capacity' USING ERRCODE='23514'; END IF;
 ELSIF NEW.state=OLD.state AND NEW.attendance<>OLD.attendance THEN
 IF s.status<>'scheduled' OR s.starts_at>clock_timestamp() OR OLD.state<>'booked' OR OLD.attendance<>'unrecorded' OR NEW.attendance='unrecorded' THEN RAISE EXCEPTION 'Attendance unavailable' USING ERRCODE='23514'; END IF;
 NEW.attendance_at:=clock_timestamp();
 ELSE RAISE EXCEPTION 'Invalid agenda transition' USING ERRCODE='23514';
 END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER agenda_reservation_guard BEFORE INSERT OR UPDATE ON agenda_reservation FOR EACH ROW EXECUTE FUNCTION agenda_reservation_validate();

CREATE FUNCTION agenda_promote() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE candidate uuid;
BEGIN
 IF OLD.state='booked' AND NEW.state='cancelled' AND EXISTS(SELECT 1 FROM agenda_session s WHERE s.tenant_id=NEW.tenant_id AND s.unit_id=NEW.unit_id AND s.id=NEW.session_id AND s.status='scheduled' AND s.starts_at>clock_timestamp()) THEN
 SELECT r.id INTO candidate FROM agenda_reservation r WHERE r.tenant_id=NEW.tenant_id AND r.unit_id=NEW.unit_id AND r.session_id=NEW.session_id AND r.state='waiting' AND agenda_student_available(r.tenant_id,r.unit_id,r.student_id,r.session_id) ORDER BY r.created_at,r.id LIMIT 1;
 IF candidate IS NOT NULL THEN UPDATE agenda_reservation SET state='booked' WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=candidate; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER agenda_promote_waitlist AFTER UPDATE ON agenda_reservation FOR EACH ROW EXECUTE FUNCTION agenda_promote();

CREATE FUNCTION agenda_cancel_reservations() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF NEW.status='cancelled' THEN UPDATE agenda_reservation SET state='cancelled' WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND session_id=NEW.id AND state IN('booked','waiting'); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER agenda_cancel_session AFTER UPDATE ON agenda_session FOR EACH ROW EXECUTE FUNCTION agenda_cancel_reservations();
REVOKE ALL ON FUNCTION agenda_class_validate(),agenda_session_validate(),agenda_reservation_validate(),agenda_promote(),agenda_cancel_reservations() FROM PUBLIC;

-- Local fixture training. Owner-only until professor/student principal scoping is verified.
-- No protected media, real health data, diagnoses or automated prescriptions.
SET search_path=athlyon,pg_catalog;
CREATE TABLE training_exercise_catalog(
 code text PRIMARY KEY, name text NOT NULL, category text NOT NULL, description text NOT NULL
);
INSERT INTO training_exercise_catalog(code,name,category,description) VALUES
 ('squat','Agachamento','Força','Exemplo de movimento de flexão e extensão dos joelhos e quadris.'),
 ('row','Remada','Força','Exemplo de movimento de puxada dos braços em direção ao tronco.'),
 ('press','Supino','Força','Exemplo de movimento de empurrar resistência à frente do peito.'),
 ('bridge','Ponte de quadril','Mobilidade','Exemplo de elevação controlada do quadril.'),
 ('walk','Caminhada','Condicionamento','Exemplo de atividade de locomoção contínua.'),
 ('plank','Prancha','Estabilidade','Exemplo de posição estática de sustentação do corpo.');
REVOKE ALL ON training_exercise_catalog FROM PUBLIC;
GRANT SELECT ON training_exercise_catalog TO athlyon_app;
CREATE TABLE training_workout(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,student_id uuid NOT NULL,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
 authored_by uuid NOT NULL REFERENCES principal(id),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,unit_id,id), UNIQUE(tenant_id,unit_id,student_id,id),
 FOREIGN KEY(tenant_id,student_id,unit_id) REFERENCES student_unit(tenant_id,student_id,unit_id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE TABLE training_workout_item(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,workout_id uuid NOT NULL,
 exercise_code text NOT NULL REFERENCES training_exercise_catalog(code), position integer NOT NULL CHECK(position BETWEEN 1 AND 30),
 target_sets integer NOT NULL CHECK(target_sets BETWEEN 1 AND 20),
 target_reps integer NOT NULL CHECK(target_reps BETWEEN 1 AND 100),
 rest_seconds integer NOT NULL CHECK(rest_seconds BETWEEN 0 AND 3600),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,workout_id,id),UNIQUE(tenant_id,unit_id,workout_id,position),
 FOREIGN KEY(tenant_id,unit_id,workout_id) REFERENCES training_workout(tenant_id,unit_id,id)
);
CREATE TABLE training_assignment(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,student_id uuid NOT NULL,workout_id uuid NOT NULL,
 instructor_id uuid NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,workout_id),
 FOREIGN KEY(tenant_id,unit_id,student_id,workout_id) REFERENCES training_workout(tenant_id,unit_id,student_id,id),
 FOREIGN KEY(tenant_id,instructor_id) REFERENCES team_principal(tenant_id,principal_id)
);
CREATE TABLE training_session(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,student_id uuid NOT NULL,workout_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','finished')),
 started_at timestamptz NOT NULL DEFAULT now(),finished_at timestamptz,
 CHECK((status='open' AND finished_at IS NULL) OR (status='finished' AND finished_at>=started_at)),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,workout_id,id),
 FOREIGN KEY(tenant_id,unit_id,student_id,workout_id) REFERENCES training_workout(tenant_id,unit_id,student_id,id)
);
CREATE UNIQUE INDEX training_one_open_session ON training_session(tenant_id,unit_id,student_id,workout_id) WHERE status='open';
CREATE TABLE training_set(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,workout_id uuid NOT NULL,session_id uuid NOT NULL,item_id uuid NOT NULL,
 set_index integer NOT NULL CHECK(set_index BETWEEN 1 AND 20),
 reps integer NOT NULL CHECK(reps BETWEEN 0 AND 200),load_grams integer NOT NULL CHECK(load_grams BETWEEN 0 AND 500000),
 outcome text NOT NULL CHECK(outcome IN('completed','skipped')),
 CHECK((outcome='completed' AND reps>0) OR (outcome='skipped' AND reps=0 AND load_grams=0)),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,unit_id,session_id,item_id,set_index),
 FOREIGN KEY(tenant_id,unit_id,workout_id,session_id) REFERENCES training_session(tenant_id,unit_id,workout_id,id),
 FOREIGN KEY(tenant_id,unit_id,workout_id,item_id) REFERENCES training_workout_item(tenant_id,unit_id,workout_id,id)
);
CREATE TABLE training_assessment(
 tenant_id uuid NOT NULL,id uuid NOT NULL,unit_id uuid NOT NULL,student_id uuid NOT NULL,
 metric text NOT NULL CHECK(metric IN ('body_mass_grams','height_mm','duration_seconds')),
 value integer NOT NULL CHECK(value>0), recorded_by uuid NOT NULL REFERENCES principal(id),
 CHECK((metric='body_mass_grams' AND value BETWEEN 1000 AND 500000) OR (metric='height_mm' AND value BETWEEN 200 AND 2600) OR (metric='duration_seconds' AND value BETWEEN 1 AND 86400)),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,student_id,unit_id) REFERENCES student_unit(tenant_id,student_id,unit_id),
 FOREIGN KEY(tenant_id,unit_id) REFERENCES unit(tenant_id,id)
);
CREATE INDEX training_workout_student ON training_workout(tenant_id,unit_id,student_id,created_at);
CREATE INDEX training_session_student ON training_session(tenant_id,unit_id,student_id,started_at);
CREATE INDEX training_assessment_student ON training_assessment(tenant_id,unit_id,student_id,created_at);
DO $$DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['training_workout','training_workout_item','training_assignment','training_session','training_set','training_assessment'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
  EXECUTE format('CREATE POLICY training_owner_read ON %I FOR SELECT TO athlyon_app USING(can_unit(tenant_id,unit_id,''identity.link''))',tbl);
  EXECUTE format('CREATE POLICY training_owner_insert ON %I FOR INSERT TO athlyon_app WITH CHECK(can_unit(tenant_id,unit_id,''identity.link''))',tbl);
  EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',tbl);
  EXECUTE format('GRANT SELECT ON %I TO athlyon_app',tbl);
  EXECUTE format('CREATE TRIGGER audit_training AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION audit_write()',tbl);
 END LOOP;
END $$;
CREATE POLICY training_session_owner_update ON training_session FOR UPDATE TO athlyon_app USING(can_unit(tenant_id,unit_id,'identity.link')) WITH CHECK(can_unit(tenant_id,unit_id,'identity.link'));
GRANT INSERT(tenant_id,id,unit_id,student_id,name,authored_by) ON training_workout TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,workout_id,exercise_code,position,target_sets,target_reps,rest_seconds) ON training_workout_item TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,student_id,workout_id,instructor_id) ON training_assignment TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,student_id,workout_id),UPDATE(status,finished_at) ON training_session TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,workout_id,session_id,item_id,set_index,reps,load_grams,outcome) ON training_set TO athlyon_app;
GRANT INSERT(tenant_id,id,unit_id,student_id,metric,value,recorded_by) ON training_assessment TO athlyon_app;
CREATE FUNCTION training_validate_set() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
DECLARE state text; bound integer;
BEGIN
 SELECT status INTO state FROM training_session WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.session_id AND workout_id=NEW.workout_id FOR UPDATE;
 SELECT target_sets INTO bound FROM training_workout_item WHERE tenant_id=NEW.tenant_id AND unit_id=NEW.unit_id AND id=NEW.item_id AND workout_id=NEW.workout_id;
 IF state IS DISTINCT FROM 'open' OR bound IS NULL OR NEW.set_index>bound THEN RAISE EXCEPTION 'Training set not allowed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION training_finish_session() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,athlyon AS $$
BEGIN
 IF OLD.status<>'open' OR NEW.status<>'finished' THEN RAISE EXCEPTION 'Training session is immutable after finish' USING ERRCODE='23514'; END IF;
 NEW.finished_at:=clock_timestamp(); RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION training_validate_set(),training_finish_session() FROM PUBLIC;
CREATE TRIGGER training_set_validate BEFORE INSERT ON training_set FOR EACH ROW EXECUTE FUNCTION training_validate_set();
CREATE TRIGGER training_finish BEFORE UPDATE ON training_session FOR EACH ROW EXECUTE FUNCTION training_finish_session();
CREATE TRIGGER audit_training_finish AFTER UPDATE ON training_session FOR EACH ROW EXECUTE FUNCTION audit_write();

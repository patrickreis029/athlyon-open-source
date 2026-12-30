// Loopback fixture compatibility for PostgreSQL 17 ownership transfer rules.
// Historical migration SQL stays immutable; this map is an explicit reviewed allowlist.
import {createHash} from 'node:crypto';
const approved = {
  "0002_authorization_and_audit.sql": {
    "checksum": "06116580ce18e77af37a47ad1f39e5b815172066cc3b2da724b05f4c5cc8e233",
    "transfers": [
      {
        "statement": "ALTER FUNCTION audit_write() OWNER TO athlyon_audit_writer;",
        "acl": [],
        "schema": "athlyon",
        "function": "audit_write()",
        "owner": "athlyon_audit_writer",
        "trigger": true
      },
      {
        "statement": "ALTER FUNCTION link_student_home() OWNER TO athlyon_link_writer;",
        "acl": [],
        "schema": "athlyon",
        "function": "link_student_home()",
        "owner": "athlyon_link_writer",
        "trigger": true
      }
    ]
  },
  "0004_team_permissions.sql": {
    "checksum": "eb292e008e094adeae12ea28322cdb926bc0aac69c4958059b906d5f2b302927",
    "transfers": [
      {
        "statement": "ALTER FUNCTION team_owner(uuid) OWNER TO athlyon_team_reader;",
        "acl": [
          "REVOKE ALL ON FUNCTION team_owner(uuid) FROM PUBLIC;",
          "GRANT EXECUTE ON FUNCTION team_owner(uuid) TO athlyon_app,athlyon_team_reader;"
        ],
        "schema": "athlyon",
        "function": "team_owner(uuid)",
        "owner": "athlyon_team_reader",
        "trigger": false
      },
      {
        "statement": "ALTER FUNCTION team_target(uuid,uuid) OWNER TO athlyon_team_reader;",
        "acl": [
          "REVOKE ALL ON FUNCTION team_target(uuid,uuid) FROM PUBLIC;",
          "GRANT EXECUTE ON FUNCTION team_target(uuid,uuid) TO athlyon_app;"
        ],
        "schema": "athlyon",
        "function": "team_target(uuid,uuid)",
        "owner": "athlyon_team_reader",
        "trigger": false
      },
      {
        "statement": "ALTER FUNCTION team_profile_enabled(uuid,uuid,uuid) OWNER TO athlyon_team_reader;",
        "acl": [
          "REVOKE ALL ON FUNCTION team_profile_enabled(uuid,uuid,uuid) FROM PUBLIC;",
          "GRANT EXECUTE ON FUNCTION team_profile_enabled(uuid,uuid,uuid) TO athlyon_app;"
        ],
        "schema": "athlyon",
        "function": "team_profile_enabled(uuid,uuid,uuid)",
        "owner": "athlyon_team_reader",
        "trigger": false
      }
    ]
  },
  "0012_crm.sql": {
    "checksum": "4de60a34a058c8e05fd43ac279dec70dcfd6c50d38cb37db418fb707d0ef41ad",
    "transfers": [
      {
        "statement": "ALTER FUNCTION crm_record_activity() OWNER TO athlyon_crm_activity_writer;",
        "acl": [
          "REVOKE ALL ON FUNCTION crm_lead_guard(),crm_opportunity_guard(),crm_task_guard(),crm_record_activity() FROM PUBLIC;"
        ],
        "schema": "athlyon",
        "function": "crm_record_activity()",
        "owner": "athlyon_crm_activity_writer",
        "trigger": true
      }
    ]
  },
  "0015_operations_local.sql": {
    "checksum": "bfe04f2a960a2104ecb476d510725ec98475abd1e463bdb3adb84de6788f0692",
    "transfers": [
      {
        "statement": "ALTER FUNCTION capture_operational_event() OWNER TO athlyon_event_writer;",
        "acl": [],
        "schema": "athlyon",
        "function": "capture_operational_event()",
        "owner": "athlyon_event_writer",
        "trigger": true
      }
    ]
  },
  "0016_platform_local.sql": {
    "checksum": "bdec91b2d6ebf93c347b37c4b74a2b549394643d501624dda8b19ee288db5e20",
    "transfers": [
      {
        "statement": "ALTER FUNCTION audit_control() OWNER TO athlyon_platform_audit;",
        "acl": [],
        "schema": "athlyon_platform",
        "function": "audit_control()",
        "owner": "athlyon_platform_audit",
        "trigger": true
      }
    ]
  },
  "0022_privacy_local.sql": {
    "checksum": "24036dbb695c3bfb1ee088c3fa080ee8ddd8adbaad886f124db9a69d5a5ddd8c",
    "transfers": [
      {
        "statement": "ALTER FUNCTION privacy_capture_history() OWNER TO athlyon_privacy_history_writer;",
        "acl": [],
        "schema": "athlyon",
        "function": "privacy_capture_history()",
        "owner": "athlyon_privacy_history_writer",
        "trigger": true
      }
    ]
  },
  "0027_contract_terms.sql": {
    "checksum": "596a7db6717c558728ec9fd52e95d2f29cb05222c6af3eeb72d8d8fb57c1bdbf",
    "transfers": [
      {
        "statement": "ALTER FUNCTION capture_enrollment_terms() OWNER TO athlyon_contract_snapshot_writer;",
        "acl": [],
        "schema": "athlyon",
        "function": "capture_enrollment_terms()",
        "owner": "athlyon_contract_snapshot_writer",
        "trigger": true
      }
    ]
  },
  "0028_enrollment_workflow.sql": {
    "checksum": "2071fb9a4f178adb8ab6e6bd8ed557f5fd8b24125b76738bfff6ae8373fb8d08",
    "transfers": [
      {
        "statement": "ALTER FUNCTION enrollmentflow_sign_accepted(uuid,uuid,uuid,uuid,text) OWNER TO athlyon_domain;",
        "acl": [
          "REVOKE ALL ON FUNCTION enrollmentflow_sign_accepted(uuid,uuid,uuid,uuid,text) FROM PUBLIC;",
          "GRANT EXECUTE ON FUNCTION enrollmentflow_sign_accepted(uuid,uuid,uuid,uuid,text) TO athlyon_app;"
        ],
        "schema": "athlyon",
        "function": "enrollmentflow_sign_accepted(uuid,uuid,uuid,uuid,text)",
        "owner": "athlyon_domain",
        "trigger": false
      }
    ]
  },
  "0029_system_terms_acceptance.sql": {
    "checksum": "67fb10f587c815d8fd826b461ae8f298ac790e4815a48834801d45147c8a17eb",
    "transfers": [
      {
        "statement": "ALTER FUNCTION capture_enrollment_system_terms() OWNER TO athlyon_system_snapshot_writer;",
        "acl": [],
        "schema": "athlyon",
        "function": "capture_enrollment_system_terms()",
        "owner": "athlyon_system_snapshot_writer",
        "trigger": true
      }
    ]
  },
  "0030_saas_commercial_policy.sql": {
    "checksum": "2087424d8a05155e11db4d6deb93f5e859a4ab75ecf8a9f6cfdc7150608544da",
    "transfers": [
      {
        "statement": "ALTER FUNCTION saas_company_scope() OWNER TO athlyon_saas_scope_reader;",
        "acl": [
          "REVOKE ALL ON FUNCTION saas_company_scope() FROM PUBLIC;",
          "GRANT EXECUTE ON FUNCTION saas_company_scope() TO athlyon_app;"
        ],
        "schema": "athlyon",
        "function": "saas_company_scope()",
        "owner": "athlyon_saas_scope_reader",
        "trigger": false
      }
    ]
  },
  "0031_enrollment_lifecycle_request.sql": {
    "checksum": "c43959931e89cac9c500546df7f64febb9e1016b45fb0bd5065878d55b979a07",
    "transfers": [
      {
        "statement": "ALTER FUNCTION capture_lifecycle_history() OWNER TO athlyon_lifecycle_history_writer;",
        "acl": [],
        "schema": "athlyon",
        "function": "capture_lifecycle_history()",
        "owner": "athlyon_lifecycle_history_writer",
        "trigger": true
      }
    ]
  },
  "0039_bound_team_invitation.sql": {
    "checksum": "ac9ea88f0738576ad228dfdf085ed195134338461597d5dbd29517046c3d20b1",
    "transfers": [
      {
        "statement": "ALTER FUNCTION bound_invite_eligible(uuid,uuid,uuid,uuid,uuid) OWNER TO athlyon_invite_eligibility;",
        "acl": [
          "REVOKE ALL ON FUNCTION bound_invite_eligible(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;",
          "GRANT EXECUTE ON FUNCTION bound_invite_eligible(uuid,uuid,uuid,uuid,uuid) TO athlyon_invite_acceptor;"
        ],
        "schema": "athlyon",
        "function": "bound_invite_eligible(uuid,uuid,uuid,uuid,uuid)",
        "owner": "athlyon_invite_eligibility",
        "trigger": false
      }
    ]
  },
  "0044_company_provisioning_fixture.sql": {
    "checksum": "47e8e6f8022040d64160bad238f097caf05e80ed75247d006e2206f7021ae995",
    "transfers": [
      {
        "statement": "ALTER FUNCTION provision_company_fixture(uuid,uuid) OWNER TO athlyon_company_provisioner;",
        "acl": [],
        "schema": "athlyon_platform",
        "function": "provision_company_fixture(uuid,uuid)",
        "owner": "athlyon_company_provisioner",
        "trigger": false
      }
    ]
  }
};
// These three historical files intentionally inherited the preceding path.
// Establish their reviewed path explicitly, including an incremental restart.
const inheritedPath = {
 '0020_benefits_fixture.sql':'504d08095ff4571e274fc61f451c2fa902b23e750ba85c9ced393ad73e225658',
 '0026_student_profile.sql':'8e4f5e81b80a3bc6dc089d9f210c972b26c23a5d95bca15dd480d0ea0b4eccea',
 '0030_saas_commercial_policy.sql':'2087424d8a05155e11db4d6deb93f5e859a4ab75ecf8a9f6cfdc7150608544da'
};
const ownership=/\bALTER\s+(?:FUNCTION|ROUTINE|PROCEDURE)\s+[^;]+?\bOWNER\s+TO\b/i;
export function nativeMigrationSql(migration){
 const entry=approved[migration.name];
 const pathChecksum=inheritedPath[migration.name];
 const actual=createHash('sha256').update(migration.sql).digest('hex');
 if(pathChecksum&&(migration.checksum!==pathChecksum||actual!==pathChecksum))throw new Error('Native compatibility checksum mismatch');
 const path=pathChecksum?'SET search_path=athlyon,pg_catalog;\n':'';
 if(!entry){
  if(ownership.test(migration.sql))throw new Error('Unreviewed native ownership transfer');
  return path+migration.sql;
 }
 if(migration.checksum!==entry.checksum||actual!==entry.checksum)throw new Error('Native compatibility checksum mismatch');
 let sql=migration.sql;
 for(const {statement,acl,schema,function:fn,owner,trigger} of entry.transfers){
  const old=[statement,...acl].join('\n');
  if(sql.split(old).length!==2)throw new Error('Native compatibility statement mismatch');
  const qualified=schema+'.'+fn;
  const replacement=[...acl,
    'GRANT CREATE ON SCHEMA '+schema+' TO '+owner+';',
    statement,
    'REVOKE CREATE ON SCHEMA '+schema+' FROM '+owner+';',
    ...(trigger?['SET LOCAL ROLE '+owner+';',
      'GRANT EXECUTE ON FUNCTION '+qualified+' TO athlyon_dev_migrator;',
      'RESET ROLE;']:[])
  ].join('\n');
  sql=sql.replace(old,replacement);
 }
 return path+sql;
}

// Only existing checksum-pinned trigger owners may temporarily delegate the
// EXECUTE necessary for CREATE TRIGGER in later migration files. Cleanup also
// handles fixture databases applied by this adapter before cleanup was added.
export function nativeTriggerAccessSql(manifest,grant){
 const statements=[];
 for(const migration of manifest){
  const entry=approved[migration.name];
  if(!entry)continue;
  if(migration.checksum!==entry.checksum)throw new Error('Native compatibility checksum mismatch');
  for(const {schema,function:fn,owner,trigger} of entry.transfers){
   if(!trigger)continue;
   statements.push('SET LOCAL ROLE '+owner+';');
   statements.push((grant?'GRANT EXECUTE ON FUNCTION ':'REVOKE EXECUTE ON FUNCTION ')+schema+'.'+fn+(grant?' TO ':' FROM ')+'athlyon_dev_migrator;');
   statements.push('RESET ROLE;');
  }
 }
 return statements.join('\n');
}

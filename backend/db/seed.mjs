// Deterministic synthetic fixture UUIDs; nothing refers to real people or firms.
const fixtureId=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const demoIds=Object.freeze({
  tenantId:fixtureId(1),otherTenantId:fixtureId(2),
  companyId:fixtureId(3),otherCompanyId:fixtureId(4),
  unitId:fixtureId(5),secondUnitId:fixtureId(6),otherUnitId:fixtureId(7),otherSecondUnitId:fixtureId(8),
  actorId:fixtureId(9),otherActorId:fixtureId(10),receptionActorId:fixtureId(11),financeActorId:fixtureId(12),
  studentId:fixtureId(13),planId:fixtureId(14),otherStudentId:fixtureId(15),otherPlanId:fixtureId(16),
  disabledActorId:fixtureId(17),auditorActorId:fixtureId(18),employeeActorId:fixtureId(19),otherEmployeeActorId:fixtureId(20),
});
export async function seedDemo(db){
  if(process.env.NODE_ENV==='production')throw new Error('Synthetic fixtures unavailable in production');
  const d=demoIds;
  await db.transaction(async tx=>{
    await tx.exec('SET LOCAL search_path=athlyon,pg_catalog');
    for(const [tenant,name] of [[d.tenantId,'Rede Demo Athlyon'],[d.otherTenantId,'Rede isolada fictícia']])
      await tx.query('INSERT INTO tenant(id,name) VALUES($1,$2) ON CONFLICT DO NOTHING',[tenant,name]);
    for(const [tenant,company,name,cnpj] of [[d.tenantId,d.companyId,'Empresa Demo','DEMO0000000001'],[d.otherTenantId,d.otherCompanyId,'Empresa B fictícia','DEMO0000000002']])
      await tx.query('INSERT INTO company(tenant_id,id,legal_name,cnpj) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[tenant,company,name,cnpj]);
    for(const [tenant,unit,company,name] of [[d.tenantId,d.unitId,d.companyId,'Unidade Centro'],[d.tenantId,d.secondUnitId,d.companyId,'Unidade Norte'],[d.otherTenantId,d.otherUnitId,d.otherCompanyId,'Unidade B1'],[d.otherTenantId,d.otherSecondUnitId,d.otherCompanyId,'Unidade B2']])
      await tx.query('INSERT INTO unit(tenant_id,id,company_id,name) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[tenant,unit,company,name]);
    for(const [idx,principal,enabled] of [[30,d.actorId,true],[31,d.otherActorId,true],[32,d.receptionActorId,true],[33,d.financeActorId,true],[34,d.disabledActorId,false],[35,d.auditorActorId,true],[36,d.employeeActorId,true],[37,d.otherEmployeeActorId,true]])
      await tx.query('INSERT INTO principal(id,auth_subject,enabled) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[principal,fixtureId(idx),enabled]);
    for(const [idx,tenant,principal,unit,role] of [[21,d.tenantId,d.actorId,null,'owner'],[22,d.otherTenantId,d.otherActorId,null,'owner'],[23,d.tenantId,d.receptionActorId,d.unitId,'reception'],[24,d.tenantId,d.financeActorId,d.unitId,'finance'],[25,d.tenantId,d.disabledActorId,null,'owner'],[26,d.tenantId,d.auditorActorId,d.unitId,'auditor']])
      await tx.query('INSERT INTO membership(tenant_id,id,principal_id,unit_id,role_name) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[tenant,fixtureId(idx),principal,unit,role]);
    for(const [tenant,principal,name] of [[d.tenantId,d.employeeActorId,'Colaborador Demo'],[d.otherTenantId,d.otherEmployeeActorId,'Colaborador B fictício'],[d.tenantId,d.receptionActorId,'Recepção Demo'],[d.tenantId,d.financeActorId,'Financeiro Demo'],[d.tenantId,d.auditorActorId,'Auditoria Demo']])
      await tx.query('INSERT INTO team_principal(tenant_id,principal_id,display_name) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[tenant,principal,name]);
  });
  for(const [tenantId,unitId,actorId,student,plan,memberRef] of [[d.tenantId,d.unitId,d.actorId,d.studentId,d.planId,'DEMO-001'],[d.otherTenantId,d.otherUnitId,d.otherActorId,d.otherStudentId,d.otherPlanId,'DEMO-B001']]){
    await db.withContext({tenantId,unitId,actorId},async tx=>{
      await tx.query('INSERT INTO student(tenant_id,id,home_unit_id,display_name,member_ref) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[tenantId,student,unitId,'Aluno Exemplo',memberRef]);
      await tx.query('INSERT INTO plan(tenant_id,id,unit_id,name,amount_minor,currency,period) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',[tenantId,plan,unitId,'Mensalidade Demo',9900,'BRL','monthly']);
    });
  }
  return {...d};
}

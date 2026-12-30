import test from 'node:test';
import assert from 'node:assert/strict';
import {financeRoute} from './finance.ts';
import type {Context,Tx} from '../domain.ts';
test('report mapper: category totals, query scoping, exact category label and fail-closed mismatch',async()=>{
 const context={tenantId:'tenant-demo',unitId:'unit-demo',actorId:'actor-demo'} as Context;
 const params=['tenant-demo','unit-demo','2027-02-01','2027-02-28'];let groups=[{category:'Serviços',obligation_count:'2',revenue:'1200',expense:'200'},{category:'Custos',obligation_count:'1',revenue:'0',expense:'5000'}];
 const tx:Tx={query:async(sql,values)=>{
  assert.deepEqual(values,params);
  assert.match(sql,/tenant_id=\$1 AND unit_id=\$2/);
  if(sql.includes('GROUP BY category')){assert.match(sql,/cancelled_at IS NULL AND competence_on BETWEEN \$3 AND \$4/);return {rows:groups};}
  if(sql.includes('finance_posting'))return{rows:[{inflow:'10',outflow:'8',fees:'1'}]};
  if(sql.includes('finance_obligation'))return{rows:[{revenue:'1200',expense:'5200'}]};
  if(sql.includes('invoice'))return{rows:[{issued:'9000',paid:'6000'}]};
  throw new Error('Unexpected route query');
 }};
 const route=financeRoute('GET','finance-reports',undefined,undefined,new URLSearchParams({start:'2027-02-01',end:'2027-02-28'}));assert(route&&!route.write);
 const report=await route.run(tx,context,{}) as any;
 assert.equal(report.synthetic,true);assert.deepEqual(report.manualCategoryBreakdown,[{category:'Serviços',obligationCount:2,revenueMinor:1200,expenseMinor:200,netMinor:1000},{category:'Custos',obligationCount:1,revenueMinor:0,expenseMinor:5000,netMinor:-5000}]);
 assert.equal(report.cash.netMinor,2);assert.equal(report.invoiceBilling.issuedMinor,9000);
 groups=[{...groups[0]}];await assert.rejects(()=>route.run(tx,context,{}),/not reconciled/);
});

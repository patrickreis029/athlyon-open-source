import test from 'node:test';
import assert from 'node:assert/strict';
import {validateBusinessApplication as validate,fingerprintBusinessApplication as fingerprint,BusinessApplicationValidationError} from './business-application-input.mjs';
const input={
 cnpj:'12.345.678/0001-95',legalName:'DEMO Academia Fictícia Ltda.',tradeName:'DEMO  Fitness',
 businessEmail:'Demo@EXAMPLE.INVALID',businessPhone:'+55 (21) 91234-0000',website:'HTTPS://EXAMPLE.INVALID/academia',
 cep:'12345-678',street:'Rua Demonstração',addressNumberComplement:'100, sala DEMO',neighborhood:'Bairro Fictício',
 city:'Cidade Exemplo',uf:'rj',representativeName:'Pessoa Demonstração',representativeRole:'Sócio administrador',
 representativeEmail:'demo.representante@EXAMPLE.INVALID',declaredUnits:2,estimatedActiveStudents:350,representationPrivacyAcknowledged:true
};
function rejects(p,field){assert.throws(()=>validate(p),e=>e instanceof BusinessApplicationValidationError&&e.field===field&&!e.message.includes('EXAMPLE.INVALID'))}
test('canonical Brazilian application, numeric and alphanumeric CNPJ, Unicode NFC and optional data minimization',()=>{
 const x=validate({...input,legalName:'  DEMO Academia Ficti\u0301cia Ltda.  '});
 assert.equal(x.cnpj,'12345678000195');assert.equal(x.legalName,'DEMO Academia Fictícia Ltda.');assert.equal(x.tradeName,'DEMO Fitness');
 assert.equal(x.businessEmail,'Demo@example.invalid');assert.equal(x.businessPhone,'+5521912340000');
 assert.equal(x.website,'https://example.invalid/academia');assert.equal(x.cep,'12345678');assert.equal(x.uf,'RJ');
 assert.equal(x.addressNumberComplement,'100, sala DEMO');assert.equal(x.estimatedActiveStudents,350);assert.ok(Object.isFrozen(x));
 assert.deepEqual(Object.keys(x).sort(),Object.keys(input).sort());
 const y=validate({...input,cnpj:'12.abc.345/01de-35',tradeName:'',website:null,estimatedActiveStudents:0,businessPhone:'21912340000'});
 assert.equal(y.cnpj,'12ABC34501DE35');assert.equal(y.tradeName,null);assert.equal(y.website,null);assert.equal(y.estimatedActiveStudents,0);
 const {tradeName,website,...withoutOptional}=input;assert.equal(validate(withoutOptional).tradeName,null);assert.equal(validate(withoutOptional).website,null);
});
test('strict fields and acknowledgement; no CPF, payment, health, role grant, approval or extra data',()=>{
 for(const extra of [{cpf:'DEMO'},{card:'DEMO'},{health:'DEMO'},{approved:true},{role:'owner'},{tenantId:'DEMO'},{data:{}}])rejects({...input,...extra},'application');
 for(const value of [null,[],42,Object.create(null)])rejects(value,'application');
 const {legalName,...missing}=input;rejects(missing,'application');
 for(const x of [false,'true',1,null])rejects({...input,representationPrivacyAcknowledged:x},'representationPrivacyAcknowledged');
});
test('reject malformed CNPJ, CEP, phone, email, UTF-8 control and invalid UF/counts',()=>{
 for(const value of ['00000000000000','12.345.678/0001-96','12.ABC.345/01DE-34','12ＡBC34501DE35','12345678000195\n'])rejects({...input,cnpj:value},'cnpj');
 for(const value of ['1234-5678','00000-000',12345678,'12345 678'])rejects({...input,cep:value},'cep');
 for(const value of ['+1 212 1234 0000','21 81234-0000','08 91234-0000','+55 )(21) 91234-0000','+55 (21) 99999-9999','21912340000 ext 5'])rejects({...input,businessPhone:value},'businessPhone');
 for(const value of ['demo@@example.invalid','demo..x@example.invalid','demo@-example.invalid','demo@example','demo@example..invalid','demo\n@example.invalid','demo@exämple.invalid','demó@example.invalid'])rejects({...input,businessEmail:value},'businessEmail');
 for(const value of ['<script>DEMO</script>','DEMO\u202eName','DEMO\u200bName','DEMO\rName','DEMO\uD800Name','x'.repeat(200),' '])rejects({...input,legalName:value},'legalName');
 for(const value of ['XX','RJJ','R7',5])rejects({...input,uf:value},'uf');
 for(const value of [0,-1,1.5,'1',100001,Infinity,NaN])rejects({...input,declaredUnits:value},'declaredUnits');
 for(const value of [-1,1.5,'0',100000001,Infinity,NaN])rejects({...input,estimatedActiveStudents:value},'estimatedActiveStudents');
});
test('website only explicit public-looking HTTP(S) declaration, no fetch, credentials, query/fragment, encoded control or IP',()=>{
 assert.equal(validate({...input,website:'http://example.invalid'}).website,'http://example.invalid/');
 for(const value of ['file:///tmp/example','javascript:alert(1)','ftp://example.invalid','//example.invalid','https://admin:pw@example.invalid','https://@example.invalid','https://example.invalid?q=secret','https://example.invalid/#x','https://example.invalid:9443','https://127.0.0.1','https://[::1]','https://localhost','https://example.local','https://example.internal','https://example.invalid/%0a','https://example.invalid/%E2%80%AE','https://example.invalid/hello world','https://example.invalid\\x','https://-example.invalid'])rejects({...input,website:value},'website');
});
test('server-keyed idempotency fingerprint stable over canonical equivalents, differs on changed application/key; errors do not echo private values',()=>{
 const key=new Uint8Array(32).fill(17),other=new Uint8Array(32).fill(18);
 const a=fingerprint(input,key);
 assert.match(a,/^[a-f0-9]{64}$/);
 const equivalent={...input,cnpj:'12345678000195',tradeName:'DEMO Fitness',businessPhone:'21912340000',cep:'12345678',businessEmail:'Demo@example.invalid',representativeEmail:'demo.representante@example.invalid',website:'https://example.invalid/academia',uf:'RJ'};
 assert.equal(fingerprint(Object.fromEntries(Object.entries(equivalent).reverse()),key),a);
 assert.notEqual(fingerprint({...input,estimatedActiveStudents:351},key),a);
 assert.notEqual(fingerprint(input,other),a);
 assert.throws(()=>fingerprint(input,new Uint8Array(16)),/server-only/);
 assert.throws(()=>fingerprint(input,'DEMO-NOT-A-KEY'),/server-only/);
 assert.throws(()=>validate({...input,representativeName:'<DEMO-PRIVATE>'}),e=>!e.message.includes('DEMO-PRIVATE'));
});

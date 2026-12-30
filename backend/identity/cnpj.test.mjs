import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCnpj,validCnpjChecksum} from './cnpj.mjs';

test('official RFB examples validate CNPJ numeric and alphanumeric checksum while preserving root/branch strings',()=>{
 assert.deepEqual(inspectCnpj('12.ABC.345/01DE-35'),{canonical:'12ABC34501DE35',root:'12ABC345',establishment:'01DE',checkDigits:'35',format:'alphanumeric'});
 assert.deepEqual(inspectCnpj('12.345.678/0001-95'),{canonical:'12345678000195',root:'12345678',establishment:'0001',checkDigits:'95',format:'numeric'});
 assert.equal(inspectCnpj('12abc34501de35').canonical,'12ABC34501DE35');
 assert.equal(inspectCnpj(' 12.ABC.345/01DE-35 ').canonical,'12ABC34501DE35');
});
test('refuse malformed separators, Unicode, invalid DV, wrong shape, all-zero placeholder and non-string input',()=>{
 for(const value of ['12.ABC.345/01DE-34','12.ABC.345/01DE-A5','12.ABC-345/01DE.35','12ABC34501DE 35','12ＡBC34501DE35','12ABC34501DÉ35','12ABC34501DE','00000000000000','12ABC34501DE350',12345678000195,null,{},'x'.repeat(1000)])assert.equal(validCnpjChecksum(value),false);
});

import {randomUUID} from 'node:crypto';
import type {Context,Tx} from './domain.ts';
import {get} from './domain.ts';
import {fail,string,uuid} from './http.ts';

// Isolated synthetic payment processor. Never accepts amount, card,
// provider credential, recipient, or arbitrary target state from request.
export async function syntheticPayment(tx:Tx,c:Context,input:Record<string,unknown>) {
  const invoiceId=uuid(input.invoiceId,'invoiceId');
  const eventId=string(input.eventId,'eventId',100);
  const type=string(input.type,'type',20);
  if(!['pending','confirmed','refund'].includes(type)) fail(400,'Invalid synthetic event type');
  const invoice=await get(tx,c,'invoices',invoiceId);
  const previous=(await tx.query('SELECT * FROM payment_event WHERE tenant_id=$1 AND event_id=$2',[c.tenantId,eventId])).rows[0];
  if(previous) {
    if(previous.invoice_id!==invoiceId||previous.type!==type) fail(409,'Synthetic event identity conflict');
    return {duplicate:true,invoice};
  }
  await tx.query('INSERT INTO payment_event (tenant_id,unit_id,invoice_id,event_id,type,amount_minor) VALUES ($1,$2,$3,$4,$5,$6)',[c.tenantId,c.unitId,invoiceId,eventId,type,invoice.amountMinor]);
  const history=(await tx.query('SELECT type FROM payment_event WHERE tenant_id=$1 AND unit_id=$2 AND invoice_id=$3',[c.tenantId,c.unitId,invoiceId])).rows;
  const confirmed=history.some(r=>r.type==='confirmed'),refunded=history.some(r=>r.type==='refund');
  const state=confirmed?(refunded?'refunded':'paid'):'open';
  if(invoice.status==='cancelled') fail(409,'Cannot pay cancelled invoice in fixture');
  if(state!==invoice.status) {
    await tx.query('UPDATE invoice SET status=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[c.tenantId,c.unitId,invoiceId,state]);
    const enrollment=(await tx.query('SELECT status,period_snapshot FROM enrollment WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[c.tenantId,c.unitId,invoice.enrollmentId])).rows[0];
    const eligibleLifecycle=enrollment?.status==='pending_payment'||enrollment?.status==='active';
    // A financial event must never undo an administrative lifecycle. Blocking
    // is an independent student overlay and never modified by this processor.
    if(state==='paid'&&eligibleLifecycle) {
      await tx.query("UPDATE enrollment SET status='active' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3",[c.tenantId,c.unitId,invoice.enrollmentId]);
      const term: Record<string,string>={monthly:'1 month',quarterly:'3 months',semiannual:'6 months',annual:'1 year',daily:'1 day'};
      if(!term[enrollment?.period_snapshot]) fail(409,'Unsupported coverage period');
      await tx.query("UPDATE entitlement SET status='active',valid_from=now(),valid_until=now()+$4::interval WHERE tenant_id=$1 AND unit_id=$2 AND invoice_id=$3",[c.tenantId,c.unitId,invoiceId,term[enrollment.period_snapshot]]);
    } else if(state==='refunded') {
      if(eligibleLifecycle) await tx.query("UPDATE enrollment SET status='pending_payment' WHERE tenant_id=$1 AND unit_id=$2 AND id=$3",[c.tenantId,c.unitId,invoice.enrollmentId]);
      await tx.query("UPDATE entitlement SET status='revoked' WHERE tenant_id=$1 AND unit_id=$2 AND invoice_id=$3 AND status<>'revoked'",[c.tenantId,c.unitId,invoiceId]);
    }
  }
  const paymentState=confirmed?(refunded?'refunded':'confirmed'):'pending';
  const prior=(await tx.query('SELECT * FROM payment WHERE tenant_id=$1 AND unit_id=$2 AND invoice_id=$3',[c.tenantId,c.unitId,invoiceId])).rows[0];
  if(!prior) await tx.query('INSERT INTO payment (id,tenant_id,unit_id,invoice_id,amount_minor,currency,status,merchant_account_ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),c.tenantId,c.unitId,invoiceId,invoice.amountMinor,'BRL',paymentState,'fixture-no-real-merchant']);
  else if(prior.status!==paymentState) await tx.query('UPDATE payment SET status=$4 WHERE tenant_id=$1 AND unit_id=$2 AND id=$3',[c.tenantId,c.unitId,prior.id,paymentState]);
  return {duplicate:false,invoice:await get(tx,c,'invoices',invoiceId)};
}

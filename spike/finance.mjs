// In-memory domain spike; no database, authentication, PSP, network, or real money.
// An outer authorized adapter must authenticate callers and provider events.
// Event amounts are integral BRL centavos. Dates use UTC civil days [start, end).
const nonempty = (v, name) => {
  if (typeof v !== 'string' || !v.trim()) throw new TypeError(name);
  return v;
};
const centavos = (v, name) => {
  if (!Number.isSafeInteger(v) || v <= 0) throw new RangeError(name);
  return v;
};
const day = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v) ||
      !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v)
    throw new TypeError('invalid UTC civil date');
  return v;
};
const key = (...ids) => JSON.stringify(ids);
const add = (a, b) => {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new RangeError('centavos overflow');
  return sum;
};
const required = (map, k, msg) => {
  if (!map.has(k)) throw new Error(msg);
  return map.get(k);
};

export class FinanceSpike {
  #subscriptions = new Map();
  #invoices = new Map();
  #payments = new Map();
  #events = new Map();

  createSubscription({tenantId, id, kind, subjectId, start, end}) {
    [tenantId, id, subjectId].forEach(v => nonempty(v, 'identity'));
    if (!['student', 'saas'].includes(kind)) throw new TypeError('subscription kind');
    day(start); day(end);
    if (start >= end) throw new RangeError('contract window');
    const k = key(tenantId, id);
    if (this.#subscriptions.has(k)) throw new Error('subscription already exists');
    this.#subscriptions.set(k, {tenantId, id, kind, subjectId, start, end, renewal: true});
  }

  cancelRenewal({tenantId, subscriptionId}) {
    const sub = required(this.#subscriptions, key(tenantId, subscriptionId), 'unknown subscription');
    sub.renewal = false;
  }

  createInvoice({tenantId, id, subscriptionId, amount, due, start, end}) {
    [tenantId, id, subscriptionId].forEach(v => nonempty(v, 'identity'));
    const sub = required(this.#subscriptions, key(tenantId, subscriptionId), 'unknown subscription');
    centavos(amount, 'invoice amount'); day(start); day(end); day(due);
    if (!sub.renewal) throw new Error('subscription not renewable');
    if (start >= end || start < sub.start || end > sub.end) throw new RangeError('invoice coverage');
    const k = key(tenantId, id);
    if (this.#invoices.has(k)) throw new Error('invoice already exists');
    for (const invoice of this.#invoices.values()) {
      if (invoice.tenantId === tenantId && invoice.subscriptionId === subscriptionId &&
          invoice.start < end && start < invoice.end) throw new Error('overlapping coverage');
    }
    this.#invoices.set(k, {tenantId, id, subscriptionId, amount, due, start, end});
  }

  // Synthetic normalized input. A refund is an immutable operation, not a
  // cumulative refund snapshot. Pending confirmations cannot overwrite facts.
  // Same provider payment ID is bound to one invoice and one gross amount.
  applyEvent({tenantId, provider, eventId, paymentId, invoiceId, type, amount, refundId, refundAmount}) {
    [tenantId, provider, eventId, paymentId, invoiceId].forEach(v => nonempty(v, 'identity'));
    const invoice = required(this.#invoices, key(tenantId, invoiceId), 'unknown invoice');
    if (!['payment.pending','payment.confirmed','payment.refund'].includes(type))
      throw new TypeError('event type');
    centavos(amount, 'payment gross amount');
    if (type === 'payment.refund') {
      nonempty(refundId, 'refund identity');
      centavos(refundAmount, 'refund amount');
    } else if (refundId !== undefined || refundAmount !== undefined) {
      throw new TypeError('refund fields only allowed on refund');
    }
    const ek = key(tenantId, provider, eventId);
    const fingerprint = key(paymentId, invoiceId, type, amount, refundId, refundAmount);
    if (this.#events.has(ek)) {
      if (this.#events.get(ek) !== fingerprint) throw new Error('event identity conflict');
      return {applied: false, reason: 'duplicate-event'};
    }
    const pk = key(tenantId, provider, paymentId);
    const old = this.#payments.get(pk);
    if (old && (old.invoiceId !== invoiceId || old.amount !== amount))
      throw new Error('payment identity conflict');
    const next = old
      ? {...old, refunds: new Map(old.refunds)}
      : {tenantId, provider, paymentId, invoiceId, amount, confirmed: false, pending: false, refunds: new Map()};
    if (type === 'payment.pending') next.pending = true;
    if (type === 'payment.confirmed') next.confirmed = true;
    if (type === 'payment.refund') {
      if (next.refunds.has(refundId) && next.refunds.get(refundId) !== refundAmount)
        throw new Error('refund identity conflict');
      next.refunds.set(refundId, refundAmount);
    }
    let refunded = 0;
    for (const cents of next.refunds.values()) refunded = add(refunded, cents);
    if (refunded > next.amount) throw new RangeError('refund exceeds payment');
    // Calculate the projected invoice totals before committing any mutation.
    this.#totals(invoice, pk, next);
    this.#payments.set(pk, next);
    this.#events.set(ek, fingerprint);
    return {applied: true};
  }

  #totals(invoice, replacementKey, replacement) {
    let paid = 0, refunded = 0, deferredRefunds = 0, unresolved = 0;
    const collect = p => {
      if (p.tenantId !== invoice.tenantId || p.invoiceId !== invoice.id) return;
      let r = 0;
      for (const amount of p.refunds.values()) r = add(r, amount);
      if (p.confirmed) {
        paid = add(paid, p.amount);
        refunded = add(refunded, r);
      } else {
        deferredRefunds = add(deferredRefunds, r);
        unresolved++;
      }
    };
    for (const [k, p] of this.#payments) {
      if (k !== replacementKey) collect(p);
    }
    if (replacement) collect(replacement);
    return {paid, refunded, deferredRefunds, unresolved, net: paid - refunded};
  }

  invoice({tenantId, invoiceId, date}) {
    day(date);
    const invoice = required(this.#invoices, key(tenantId, invoiceId), 'unknown invoice');
    const totals = this.#totals(invoice);
    const status = totals.net >= invoice.amount ? 'paid' : totals.net > 0 ? 'partial' :
      date > invoice.due ? 'overdue' : 'open';
    return {id: invoice.id, amount: invoice.amount, status, ...totals,
      balance: Math.max(0, invoice.amount - totals.net),
      overpayment: Math.max(0, totals.net - invoice.amount)};
  }

  // Contract-window and paid coverage only. Unit, hour, tolerance, device
  // policies, physical emergency egress, and manual overrides are outside spike.
  studentAccess({tenantId, subscriptionId, date}) {
    day(date);
    const sub = required(this.#subscriptions, key(tenantId, subscriptionId), 'unknown subscription');
    if (sub.kind !== 'student') return {allowed: false, reason: 'not-student-subscription'};
    if (date < sub.start || date >= sub.end) return {allowed: false, reason: 'outside-contract'};
    for (const invoice of this.#invoices.values()) {
      if (invoice.tenantId === tenantId && invoice.subscriptionId === subscriptionId &&
          invoice.start <= date && date < invoice.end) {
        const result = this.invoice({tenantId, invoiceId: invoice.id, date});
        return result.status === 'paid' ? {allowed: true, reason: 'paid-coverage'}
          : {allowed: false, reason: 'unpaid-coverage'};
      }
    }
    return {allowed: false, reason: 'no-coverage'};
  }
}

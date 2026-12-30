// Synthetic, in-memory model only. No network, device commands, or hardware SDK.
// All IDs, credentials, event sources and timestamps are fixture values.
const requireText = (value, label) => {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(label);
};
const requireTime = (value, label) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(label);
};
const key = (...parts) => JSON.stringify(parts);
const scoped = (record, tenantId, unitId) =>
  record.tenantId === tenantId && record.unitId === unitId;
const scope = (record) => {
  requireText(record.tenantId, 'tenantId');
  requireText(record.unitId, 'unitId');
};
const assertEnum = (value, values) => {
  if (!values.includes(value)) throw new TypeError('invalid state');
};
const clone = (record) => structuredClone(record);
const stable = (value) => JSON.stringify(value);
export function createAccessModel() {
  const people = new Map();
  const rights = new Map();
  const policies = new Map();
  const decisions = new Map();
  const deliveries = new Map();
  const passages = new Map();
  const settledDecisions = new Set();
  const presences = new Map();
  const revocations = new Map();

  const publicCopy = (value) => value == null ? null : clone(value);
  function registerIdentity({tenantId, unitId, credential, personId}) {
    scope({tenantId, unitId});
    requireText(credential, 'synthetic credential');
    requireText(personId, 'personId');
    const id = key(tenantId, unitId, credential);
    if (people.has(id) && people.get(id) !== personId) throw Error('identity conflict');
    people.set(id, personId);
  }
  function putRight(record) {
    scope(record);
    requireText(record.personId, 'personId');
    assertEnum(record.state, ['pending','active','suspended','revoked','expired']);
    requireTime(record.version,'version');
    requireTime(record.expiresAt,'expiresAt');
    const id = key(record.tenantId, record.unitId, record.personId);
    const previous = rights.get(id);
    if (previous && record.version <= previous.version) throw Error('version must increase');
    rights.set(id, clone(record));
    if (record.state === 'revoked') {
      revocations.set(id, {version: record.version, state: 'pending'});
    }
  }
  function acknowledgeRevocation({tenantId, unitId, personId, version}) {
    scope({tenantId,unitId});
    const id = key(tenantId, unitId, personId);
    const entry = revocations.get(id);
    if (!entry || entry.version !== version) throw Error('unknown revocation version');
    revocations.set(id, {version, state:'acknowledged'});
  }
  function installSyntheticOfflinePolicy({tenantId,unitId,version,expiresAt,rightsSnapshot}) {
    scope({tenantId,unitId});
    requireTime(version,'policy version');
    requireTime(expiresAt,'policy expiry');
    const id = key(tenantId,unitId);
    const previous = policies.get(id);
    if (previous && previous.version >= version) throw Error('policy version must increase');
    if (!Array.isArray(rightsSnapshot)) throw new TypeError('rightsSnapshot');
    const personIds = new Set();
    for (const right of rightsSnapshot) {
      if (!scoped(right, tenantId, unitId)) throw Error('snapshot scope mismatch');
      requireText(right.personId,'personId');
      requireTime(right.expiresAt,'right expiry');
      requireTime(right.version,'right version');
      assertEnum(right.state,['pending','active','suspended','revoked','expired']);
      if (personIds.has(right.personId)) throw Error('duplicate rights in snapshot');
      personIds.add(right.personId);
    }
    policies.set(id,{version,expiresAt,rightsSnapshot:clone(rightsSnapshot)});
  }
  function decide({tenantId,unitId,requestId,credential,now,mode='online',purpose='admission'}) {
    scope({tenantId,unitId});
    requireText(requestId,'requestId');
    requireTime(now,'now');
    assertEnum(mode,['online','offline']);
    assertEnum(purpose,['admission','emergency-egress']);
    const id = key(tenantId,unitId,requestId);
    const input = {tenantId,unitId,requestId,credential,now,mode,purpose};
    if (decisions.has(id)) {
      const previous = decisions.get(id);
      if (stable(previous.input) !== stable(input)) throw Error('request conflict');
      return publicCopy(previous.result);
    }
    const personId = people.get(key(tenantId,unitId,credential)) ?? null;
    let result = {tenantId,unitId,requestId,personId,mode,policyVersion:null,
      rightVersion:null,state:'indeterminate',reason:'unknown',at:now};
    // Conceptual safety invariant only; not a device-release instruction.
    if (purpose === 'emergency-egress') {
      result = {...result,state:'not-applicable',reason:'egress-independent-of-saas'};
    } else if (!personId) {
      result = {...result,state:'denied',reason:'unknown-identity'};
    } else {
      const policy = policies.get(key(tenantId,unitId));
      if (mode === 'offline' && (!policy || now >= policy.expiresAt)) {
        result = {...result,reason:'offline-policy-unavailable-or-expired'};
      } else {
        const right = mode === 'online' ?
          rights.get(key(tenantId,unitId,personId)) :
          policy.rightsSnapshot.find(r => r.personId === personId);
        result.policyVersion = mode === 'offline' ? policy.version : null;
        result.rightVersion = right?.version ?? null;
        if (!right) {
          result = {...result,state:mode === 'online' ? 'denied' : 'indeterminate',reason:'unknown-right'};
        } else if (right.state !== 'active' || now >= right.expiresAt) {
          result = {...result,state:'denied',reason:'right-inactive-or-expired'};
        } else {
          result = {...result,state:'authorized',
            reason:mode === 'offline' ? 'cached-right-revocations-may-be-pending' : 'active-right'};
        }
      }
    }
    decisions.set(id,{input:clone(input),result:clone(result)});
    return publicCopy(result);
  }
  function recordDelivery({tenantId,unitId,requestId,state,at}) {
    scope({tenantId,unitId});
    requireTime(at,'at');
    assertEnum(state,['pending','received','failed','timeout','unknown']);
    const id = key(tenantId,unitId,requestId);
    if (!decisions.has(id) || decisions.get(id).result.state !== 'authorized') {
      throw Error('no matching admission decision');
    }
    const previous = deliveries.get(id);
    if (previous && at < previous.at) return publicCopy(previous);
    if (previous && at === previous.at && state !== previous.state) throw Error('delivery conflict');
    const entry = {tenantId,unitId,requestId,state,at};
    deliveries.set(id,entry);
    return publicCopy(entry);
  }
  function recordPassage({tenantId,unitId,sourceId,eventId,requestId,state,direction,at}) {
    scope({tenantId,unitId});
    requireText(sourceId,'synthetic sourceId');
    requireText(eventId,'eventId');
    requireText(requestId,'requestId');
    requireTime(at,'at');
    assertEnum(state,['confirmed','not-realized','unknown']);
    assertEnum(direction,['entry','exit']);
    const id = key(tenantId,unitId,sourceId,eventId);
    const entry = {tenantId,unitId,sourceId,eventId,requestId,state,direction,at};
    const prior = passages.get(id);
    if (prior) {
      if (stable(prior) !== stable(entry)) throw Error('event conflict');
      return {duplicate:true,presence:publicCopy(presences.get(id))};
    }
    const decisionId = key(tenantId,unitId,requestId);
    const decision = decisions.get(decisionId)?.result;
    if (!decision || decision.state !== 'authorized' || at < decision.at) {
      throw Error('passage outside authorized synthetic fixture');
    }
    if (state !== 'unknown' && settledDecisions.has(decisionId)) {
      throw Error('decision already settled; explicit reconciliation required');
    }
    passages.set(id,entry);
    if (state !== 'unknown') settledDecisions.add(decisionId);
    if (state === 'confirmed' && direction === 'entry') {
      presences.set(id,{tenantId,unitId,requestId,personId:decision.personId,at,sourceId,eventId});
    }
    return {duplicate:false,presence:publicCopy(presences.get(id))};
  }
  function listPresences({tenantId,unitId}) {
    scope({tenantId,unitId});
    return clone([...presences.values()].filter(x=>scoped(x,tenantId,unitId)));
  }
  function revocationStatus({tenantId,unitId,personId}) {
    scope({tenantId,unitId});
    return publicCopy(revocations.get(key(tenantId,unitId,personId)));
  }
  return Object.freeze({registerIdentity,putRight,acknowledgeRevocation,installSyntheticOfflinePolicy,
    decide,recordDelivery,recordPassage,listPresences,revocationStatus});
}

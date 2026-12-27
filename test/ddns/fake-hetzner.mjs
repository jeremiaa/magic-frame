// A stand-in for Hetzner's DNS interface (api.hetzner.cloud), for tests only.
//
// Written from the description Hetzner publishes
// (https://docs.hetzner.cloud/cloud.spec.json), because there is no Hetzner
// account here to test against. That is why it is strict: names, lifetimes and
// values the description rules out are refused, and a change only shows up in the
// zone once its action has finished.
//
//   const hz = fakeHetzner();
//   createServer(hz.handler)   // tokens: "write" may change things, "read" may not

const ZONE_ID = 42;
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const problem = (status, code, message) => [status, { error: { code, message, details: {} } }];

const VALUE = {
  A: /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/,
  TXT: /^"[^"]{1,255}"$/,
};

export function fakeHetzner({ zone = 'example.com' } = {}) {
  const pending = new Map(); // action id -> { left, finish }
  const actions = new Map(); // action id -> action
  let nextId = 1000;

  const hz = {
    zone,
    sets: new Map(), //        'home/A' -> { ttl, records, locked }, what the name servers would say
    calls: [], //              every exchange: { method, path, sent, status, reply }
    polls: 0, //               how many times a new action still answers "running"
    actionError: null, //      { code, message }: how the next action ends
    onChange: () => {}, //     called whenever the zone has changed
    values: (key) => (hz.sets.get(key)?.records ?? []).map((r) => r.value),
    handler,
  };

  const show = (key, set) => {
    const [name, type] = key.split('/');
    return { id: key, name, type, ttl: set.ttl, labels: {}, protection: { change: !!set.locked }, records: set.records, zone: ZONE_ID };
  };

  /** Accepts a change. It happens when the action is through, not before. */
  function begin(command, change) {
    const action = { id: nextId++, command, status: 'running', started: now(), finished: null, progress: 0, resources: [{ id: ZONE_ID, type: 'zone' }], error: null };
    const error = hz.actionError; hz.actionError = null;
    const finish = () => {
      Object.assign(action, { status: error ? 'error' : 'success', finished: now(), progress: 100, error });
      pending.delete(action.id);
      if (!error) { change(); hz.onChange(hz); }
    };
    actions.set(action.id, action);
    if (hz.polls > 0) pending.set(action.id, { left: hz.polls, finish }); else finish();
    return { ...action };
  }

  function look(id) {
    const p = pending.get(id);
    if (p && --p.left <= 0) p.finish();
    return actions.get(id);
  }

  /** "Lower case, not ending with a dot or the zone name, Punycode for the rest." */
  const goodName = (n) => n === '@' || (/^(\*|[a-z0-9_-]+)(\.[a-z0-9_-]+)*$/.test(n) && n !== zone && !n.endsWith(`.${zone}`));

  function badRecords(type, records) {
    if (!Array.isArray(records) || records.length < 1 || records.length > 50) return 'records: 1 to 50 are needed';
    for (const r of records) {
      const extra = Object.keys(r).filter((k) => k !== 'value' && k !== 'comment');
      if (extra.length) return `records: unknown field ${extra[0]}`;
      if ('comment' in r && typeof r.comment !== 'string') return 'records: comment is not a string';
      if (typeof r.value !== 'string' || (VALUE[type] && !VALUE[type].test(r.value))) return `records: invalid value for ${type}`;
    }
    return new Set(records.map((r) => r.value)).size === records.length ? null : 'records: values are not distinct';
  }
  const badTtl = (ttl) => ttl != null && !(Number.isInteger(ttl) && ttl >= 60 && ttl <= 2147483647);
  const unknown = (sent, ...known) => Object.keys(sent).find((k) => !known.includes(k));

  function answer(method, url, token, sent) {
    if (token !== 'write' && token !== 'read') return problem(401, 'unauthorized', 'the token you provided is invalid');
    if (method !== 'GET' && token === 'read') return problem(403, 'forbidden', 'insufficient permissions for this request');

    const [root, ...path] = url.pathname.split('/').slice(1).map(decodeURIComponent);
    if (root !== 'v1') return problem(404, 'not_found', 'not found');
    const missing = (what) => problem(404, 'not_found', `${what} not found`);
    const invalid = (message) => problem(422, 'invalid_input', message);

    // Actions, one by one or as a list.
    const of = path[0] === 'zones' && path[1] === 'actions' ? path.slice(1) : path;
    if (of[0] === 'actions' && method === 'GET') {
      if (of[1]) { const a = look(Number(of[1])); return a ? [200, { action: { ...a } }] : missing('action'); }
      const list = url.searchParams.getAll('id').map(Number).map(look).filter(Boolean).map((a) => ({ ...a }));
      return [200, { actions: list, meta: { pagination: { page: 1, per_page: 25, previous_page: null, next_page: null, last_page: 1, total_entries: list.length } } }];
    }

    if (path[0] !== 'zones' || path[2] !== 'rrsets') return missing('endpoint');
    if (path[1] !== zone && path[1] !== String(ZONE_ID)) return missing('zone');

    if (path.length === 3 && method === 'POST') {
      const { name, type, ttl = null, records } = sent;
      const odd = unknown(sent, 'name', 'type', 'ttl', 'records', 'labels');
      const wrong = odd ? `unknown field ${odd}` : !goodName(name) ? 'invalid name' : badTtl(ttl) ? 'invalid ttl' : badRecords(type, records);
      if (wrong) return invalid(wrong);
      const key = `${name}/${type}`;
      if (hz.sets.has(key)) return problem(409, 'uniqueness_error', 'an RRSet with this name and type already exists');
      const action = begin('create_rrset', () => hz.sets.set(key, { ttl, records }));
      return [201, { rrset: show(key, { ttl, records }), action }];
    }

    const [name, type, sub, verb] = path.slice(3);
    if (!name || !type) return missing('endpoint');
    if (!goodName(name)) return invalid('invalid name');
    const key = `${name}/${type}`;
    const set = hz.sets.get(key);

    if (!sub && method === 'GET') return set ? [200, { rrset: show(key, set) }] : missing('RRSet');
    if (sub !== 'actions' || method !== 'POST') return problem(405, 'method_not_allowed', 'method not allowed');
    if (!set && verb !== 'add_records') return missing('RRSet');
    if (set?.locked) return problem(423, 'protected', 'the RRSet is protected');
    const wrong = badRecords(type, sent.records);
    if (wrong) return invalid(wrong);

    if (verb === 'set_records') {
      if (unknown(sent, 'records')) return invalid(`unknown field ${unknown(sent, 'records')}`);
      return [201, { action: begin(verb, () => hz.sets.set(key, { ...set, records: sent.records })) }];
    }
    if (verb === 'add_records') {
      if (unknown(sent, 'records', 'ttl') || badTtl(sent.ttl)) return invalid('invalid ttl or unknown field');
      if (set && sent.ttl != null && sent.ttl !== set.ttl) return invalid('ttl differs from the one of the RRSet');
      return [201, { action: begin(verb, () => hz.sets.set(key, { ttl: set?.ttl ?? sent.ttl ?? null, records: [...(set?.records ?? []), ...sent.records] })) }];
    }
    if (verb === 'remove_records') {
      const gone = new Set(sent.records.map((r) => r.value));
      const rest = set.records.filter((r) => !gone.has(r.value));
      return [201, { action: begin(verb, () => (rest.length ? hz.sets.set(key, { ...set, records: rest }) : hz.sets.delete(key))) }];
    }
    return missing('endpoint');
  }

  async function handler(req, res) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let sent = null;
    let result;
    try { sent = raw ? JSON.parse(raw) : null; } catch { result = problem(400, 'json_error', 'invalid JSON'); }
    const url = new URL(req.url, 'http://hetzner.test');
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    result ??= answer(req.method, url, token, sent ?? {});
    const [status, reply] = result;
    hz.calls.push({ method: req.method, path: req.url, sent, status, reply });
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(reply));
  }

  return hz;
}

// Proves tenant isolation: a user of tenant B (Globex) cannot read, update or
// delete data of tenant A (Acme) - the API answers 404 - and the Mongoose plugin
// refuses to run any query without a tenant context.
// Run inside Docker (needs the seeded data):  docker compose exec api npm run test:tenant
const mongoose = require('mongoose');
const { connectMongo } = require('../src/infra/mongo');
const { withTenant } = require('../src/context/tenantContext');
const Ticket = require('../src/models/Ticket');

const BASE = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
let passed = 0;
let failed = 0;

function check(name, ok, detail = '') {
  if (ok) passed += 1; else failed += 1;
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`);
}

async function api(method, path, token, body) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function login(tenant, email) {
  const res = await api('POST', '/auth/login', null, { tenant, email, password: 'Password123!' });
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status}`);
  return res.body.accessToken;
}

async function main() {
  console.log('DeskFlow tenant isolation test (tenant A = Acme, tenant B = Globex)\n');
  const acme = await login('acme', 'admin@acme.test');
  const globex = await login('globex', 'admin@globex.test');
  const acmeTenantId = (await api('GET', '/tenants/me', acme)).body._id;
  const globexTenantId = (await api('GET', '/tenants/me', globex)).body._id;

  // Data of tenant A
  const ticket = (await api('POST', '/tickets', acme, { title: 'Acme secret ticket', description: 'Only Acme may see this' })).body;
  const acmeAgent = (await api('GET', '/users?role=agent', acme)).body.items[0];
  console.log(`Acme ticket ${ticket._id} (#${ticket.number}), Acme agent ${acmeAgent._id}\n`);

  console.log('1) API level - Globex admin uses Acme ids');
  const read = await api('GET', `/tickets/${ticket._id}`, globex);
  check('GET    /tickets/:acmeId           -> 404', read.status === 404, `${read.status} ${read.body.error?.code}`);
  const upd = await api('PATCH', `/tickets/${ticket._id}`, globex, { title: 'Hacked by Globex' });
  check('PATCH  /tickets/:acmeId           -> 404', upd.status === 404, String(upd.status));
  const st = await api('PATCH', `/tickets/${ticket._id}/status`, globex, { status: 'in_progress' });
  check('PATCH  /tickets/:acmeId/status    -> 404', st.status === 404, String(st.status));
  const del = await api('DELETE', `/tickets/${ticket._id}`, globex);
  check('DELETE /tickets/:acmeId           -> 404', del.status === 404, String(del.status));
  const lc = await api('GET', `/tickets/${ticket._id}/comments`, globex);
  check('GET    /tickets/:acmeId/comments  -> 404', lc.status === 404, String(lc.status));
  const ac = await api('POST', `/tickets/${ticket._id}/comments`, globex, { body: 'hi' });
  check('POST   /tickets/:acmeId/comments  -> 404', ac.status === 404, String(ac.status));
  const ru = await api('GET', `/users/${acmeAgent._id}`, globex);
  check('GET    /users/:acmeUserId         -> 404', ru.status === 404, String(ru.status));
  const uu = await api('PATCH', `/users/${acmeAgent._id}`, globex, { name: 'Hacked' });
  check('PATCH  /users/:acmeUserId         -> 404', uu.status === 404, String(uu.status));
  const du = await api('DELETE', `/users/${acmeAgent._id}`, globex);
  check('DELETE /users/:acmeUserId         -> 404', du.status === 404, String(du.status));

  const list = await api('GET', '/tickets?limit=100', globex);
  check('GET /tickets (Globex) contains only Globex tickets',
    list.body.items.every((t) => t.tenantId === globexTenantId), `${list.body.total} tickets, none from Acme`);
  const audit = await api('GET', '/audit?limit=100', globex);
  check('GET /audit (Globex) contains no Acme events',
    audit.body.items.every((e) => e.tenantId === globexTenantId), `${audit.body.total} events`);
  const inject = await api('POST', '/tickets', globex, { title: 'Injected', description: 'x', tenantId: acmeTenantId });
  check('POST /tickets with tenantId in body is rejected (400)', inject.status === 400, inject.body.error?.details?.map((d) => d.message).join('; '));
  const gTicket = list.body.items[0];
  const assign = await api('PATCH', `/tickets/${gTicket._id}`, globex, { assignee: acmeAgent._id });
  check('Assigning an Acme agent to a Globex ticket fails (400)', assign.status === 400, assign.body.error?.code);
  const own = await api('GET', `/tickets/${ticket._id}`, acme);
  check('Acme admin can still read its own ticket (200)', own.status === 200 && own.body.title === 'Acme secret ticket', String(own.status));

  console.log('\n2) Database level - the tenant plugin');
  await connectMongo();
  let unscopedError = null;
  try {
    await Ticket.find({});
  } catch (err) {
    unscopedError = err.message;
  }
  check('Query with NO tenant context throws', Boolean(unscopedError), unscopedError);
  const found = await withTenant(globexTenantId, () => Ticket.findById(ticket._id));
  check('findById(acmeId) inside Globex context returns null', found === null);
  const u = await withTenant(globexTenantId, () => Ticket.updateOne({ _id: ticket._id }, { title: 'x' }));
  check('updateOne(acmeId) inside Globex context matches 0', u.matchedCount === 0, `matched ${u.matchedCount}`);
  const d = await withTenant(globexTenantId, () => Ticket.deleteOne({ _id: ticket._id }));
  check('deleteOne(acmeId) inside Globex context deletes 0', d.deletedCount === 0, `deleted ${d.deletedCount}`);
  const agg = await withTenant(globexTenantId, () => Ticket.aggregate([{ $group: { _id: '$tenantId', n: { $sum: 1 } } }]));
  check('aggregate inside Globex context only sees Globex', agg.length === 1 && String(agg[0]._id) === globexTenantId, JSON.stringify(agg));
  const ones = await withTenant(acmeTenantId, () => Ticket.exists({ number: 1 })) && await withTenant(globexTenantId, () => Ticket.exists({ number: 1 }));
  check('Ticket #1 exists in both tenants (number unique per tenant only)', Boolean(ones));
  let dupError = null;
  try {
    await withTenant(acmeTenantId, () => Ticket.create({ number: ticket.number, title: 'dup', description: 'dup', createdBy: ticket.createdBy }));
  } catch (err) {
    dupError = err.code;
  }
  check('Same ticket number twice in one tenant is rejected (E11000)', dupError === 11000, `error code ${dupError}`);

  // Clean up
  await api('DELETE', `/tickets/${ticket._id}`, acme);
  await mongoose.disconnect();

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error('tenantTest crashed:', err);
  await mongoose.disconnect();
  process.exit(1);
});

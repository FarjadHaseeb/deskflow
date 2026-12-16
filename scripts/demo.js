// Runs the 7 acceptance-demo steps from the assignment (plus a reconnect check)
// against the running Docker stack and prints PASS/FAIL for each.
// Run on the host (it starts/stops containers):  npm run demo
const path = require('node:path');
const { execSync } = require('node:child_process');
const { io } = require('socket.io-client');
const { Kafka, logLevel, Partitioners } = require('kafkajs');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const KAFKA = process.env.KAFKA_HOST_BROKER || 'localhost:9094';
const ROOT = path.join(__dirname, '..');
const PASSWORD = 'Password123!';
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- helpers ----------
function sh(cmd, env = {}) {
  return execSync(cmd, { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

async function http(method, url, { token, body } = {}) {
  const start = Date.now();
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null, ms: Date.now() - start };
}

async function login(tenant, email) {
  const res = await http('POST', '/api/v1/auth/login', { body: { tenant, email, password: PASSWORD } });
  if (res.status !== 200) throw new Error(`login ${email} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.accessToken;
}

// A socket client that records every event it receives.
function connectSocket(name, token) {
  return new Promise((resolve, reject) => {
    const client = { name, events: [], openTicketIds: [], syncAcks: [] };
    const socket = io(BASE, { auth: (cb) => cb({ token }), transports: ['websocket'] });
    client.socket = socket;
    socket.onAny((event, data) => client.events.push({ event, data, at: Date.now() }));
    socket.on('connect', () => {
      // On every (re)connect: rejoin open tickets and get a fresh snapshot (ack).
      socket.emit('sync', { openTicketIds: client.openTicketIds }, (ack) => client.syncAcks.push({ ack, at: Date.now() }));
      resolve(client);
    });
    socket.on('connect_error', reject);
  });
}

async function waitFor(fn, timeoutMs, stepMs = 50) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await sleep(stepMs);
  }
  return null;
}

function logLines(service, sinceIso) {
  const out = sh(`docker compose logs --no-color --no-log-prefix --since ${sinceIso} ${service}`);
  return out.split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

function record(step, pass, lines) {
  results.push({ step, pass });
  console.log(`\n${pass ? 'PASS' : 'FAIL'}  ${step}`);
  lines.forEach((l) => console.log(`      ${l}`));
}

// Waits until audit-service has stored a matching event and returns it.
async function auditEvent(adminToken, ticketId, type, match = () => true) {
  return waitFor(async () => {
    const res = await http('GET', `/api/v1/audit?ticketId=${ticketId}&type=${type}&limit=100`, { token: adminToken });
    return res.body.items?.find(match);
  }, 15000, 300);
}

// ---------- the demo ----------
async function main() {
  console.log(`DeskFlow acceptance demo against ${BASE} (${new Date().toISOString()})`);
  const kafka = new Kafka({ clientId: 'deskflow-demo', brokers: [KAFKA], logLevel: logLevel.NOTHING });

  const tokens = {
    acmeCustomer: await login('acme', 'customer1@acme.test'),
    acmeAgent: await login('acme', 'agent1@acme.test'),
    acmeAdmin: await login('acme', 'admin@acme.test'),
    globexAgent: await login('globex', 'agent1@globex.test'),
    globexAdmin: await login('globex', 'admin@globex.test'),
  };
  const customer = await connectSocket('Acme customer', tokens.acmeCustomer);
  const agent = await connectSocket('Acme agent', tokens.acmeAgent);
  const globex = await connectSocket('Globex agent', tokens.globexAgent);
  console.log('Sockets connected: Acme customer, Acme agent, Globex agent');

  // (1) Customer creates a ticket -> Acme agent gets ticket:created < 1 s, Globex agent nothing.
  const t0 = Date.now();
  const created = await http('POST', '/api/v1/tickets', { token: tokens.acmeCustomer, body: { title: 'Demo: VPN not connecting', description: 'Created by the acceptance demo', priority: 'high' } });
  const ticket = created.body;
  const got = await waitFor(() => agent.events.find((e) => e.event === 'ticket:created' && e.data._id === ticket._id), 1000, 5);
  await sleep(1000); // give a wrong delivery time to show up
  const globexCreated = globex.events.filter((e) => e.event.startsWith('ticket:') || e.event.startsWith('comment:'));
  record('1. Customer creates ticket: Acme agent receives ticket:created < 1 s, Globex agent receives nothing',
    created.status === 201 && got && got.at - t0 < 1000 && globexCreated.length === 0, [
      `POST /tickets -> ${created.status}, ticket #${ticket.number} id=${ticket._id}`,
      `Acme agent got ticket:created ${got ? `${got.at - t0} ms after the POST was sent` : 'NEVER'}`,
      `Globex agent ticket/comment events: ${globexCreated.length}`,
    ]);

  // Customer opens the ticket (room join with ownership check) - used again in step 8.
  const joinAck = await customer.socket.emitWithAck('ticket:join', { ticketId: ticket._id });
  if (joinAck.ok) customer.openTicketIds.push(ticket._id);
  const globexJoin = await globex.socket.emitWithAck('ticket:join', { ticketId: ticket._id });

  // (2) Agent changes status -> customer gets ticket:updated, one email, duplicate ignored.
  // 30 s back: the Docker VM clock can differ slightly from the host clock.
  const since2 = new Date(Date.now() - 30000).toISOString();
  const changed = await http('PATCH', `/api/v1/tickets/${ticket._id}/status`, { token: tokens.acmeAgent, body: { status: 'in_progress' } });
  const updated = await waitFor(() => customer.events.find((e) => e.event === 'ticket:updated' && e.data._id === ticket._id), 2000, 5);
  const statusEvent = await auditEvent(tokens.acmeAdmin, ticket._id, 'ticket.status_changed');
  const emailsFor = () => logLines('notification-service', since2).filter((l) => l.eventId === statusEvent?.eventId && /EMAIL SENT/.test(l.msg));
  await waitFor(() => emailsFor().length > 0, 10000, 300);
  const firstCount = emailsFor().length;

  // Resend the very same event (same eventId) to Kafka, like a duplicate delivery.
  const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
  await producer.connect();
  const sameEvent = { eventId: statusEvent.eventId, type: statusEvent.type, tenantId: statusEvent.tenantId, ticketId: statusEvent.ticketId, occurredAt: statusEvent.occurredAt, payload: statusEvent.payload };
  await producer.send({ topic: 'ticket.events', messages: [{ key: sameEvent.ticketId, value: JSON.stringify(sameEvent) }] });
  await producer.disconnect();
  const dupLine = await waitFor(() => logLines('notification-service', since2).find((l) => l.eventId === statusEvent.eventId && /Duplicate/.test(l.msg)), 10000, 300);
  const secondCount = emailsFor().length;
  const auditCopies = (await http('GET', `/api/v1/audit?ticketId=${ticket._id}&limit=100`, { token: tokens.acmeAdmin })).body.items.filter((i) => i.eventId === statusEvent.eventId).length;
  record('2. Agent changes status: customer gets ticket:updated, one email logged, resent event logs no second email',
    changed.status === 200 && updated && firstCount === 1 && dupLine && secondCount === 1 && auditCopies === 1, [
      `PATCH /tickets/:id/status open->in_progress -> ${changed.status}`,
      `Customer got ticket:updated: ${updated ? `yes (status=${updated.data.status})` : 'NO'}`,
      `eventId ${statusEvent.eventId}`,
      `Emails logged before resend: ${firstCount}; after resending the same event: ${secondCount}`,
      `notification-service: "${dupLine?.msg}"`,
      `Audit log copies of this eventId: ${auditCopies}`,
      `Socket join check: customer join ok=${joinAck.ok}, Globex agent join -> ${globexJoin.error}`,
    ]);

  // (3) Cache: MISS -> HIT -> MISS after an update.
  const listUrl = '/api/v1/tickets?priority=high&limit=5';
  const a = await http('GET', listUrl, { token: tokens.acmeAgent });
  const b = await http('GET', listUrl, { token: tokens.acmeAgent });
  const upd = await http('PATCH', `/api/v1/tickets/${ticket._id}`, { token: tokens.acmeAgent, body: { title: 'Demo: VPN not connecting (updated)' } });
  const c = await http('GET', listUrl, { token: tokens.acmeAgent });
  const xc = [a, b, c].map((r) => r.headers.get('x-cache'));
  record('3. GET /tickets shows X-Cache MISS, then HIT, then MISS after an update',
    xc.join(',') === 'MISS,HIT,MISS', [
      `GET ${listUrl} -> ${a.status} X-Cache: ${xc[0]} (${a.ms} ms)`,
      `GET ${listUrl} -> ${b.status} X-Cache: ${xc[1]} (${b.ms} ms)`,
      `PATCH /tickets/:id (title) -> ${upd.status}`,
      `GET ${listUrl} -> ${c.status} X-Cache: ${xc[2]} (${c.ms} ms)`,
    ]);

  // (4) Globex admin requests an Acme ticket id -> 404 (read, update, delete).
  const r4 = await http('GET', `/api/v1/tickets/${ticket._id}`, { token: tokens.globexAdmin });
  const u4 = await http('PATCH', `/api/v1/tickets/${ticket._id}`, { token: tokens.globexAdmin, body: { priority: 'low' } });
  const d4 = await http('DELETE', `/api/v1/tickets/${ticket._id}`, { token: tokens.globexAdmin });
  record('4. Globex admin requesting an Acme ticket id gets 404',
    r4.status === 404 && u4.status === 404 && d4.status === 404, [
      `GET    /tickets/${ticket._id} -> ${r4.status} ${JSON.stringify(r4.body)}`,
      `PATCH  /tickets/${ticket._id} -> ${u4.status}`,
      `DELETE /tickets/${ticket._id} -> ${d4.status}`,
    ]);

  // (5) Six login attempts within a minute -> the sixth gets 429 + Retry-After.
  const email = `ratelimit-${Date.now()}@acme.test`;
  const attempts = [];
  for (let i = 1; i <= 6; i += 1) {
    const r = await http('POST', '/api/v1/auth/login', { body: { tenant: 'acme', email, password: 'wrong-password' } });
    attempts.push(`attempt ${i}: ${r.status}${r.headers.get('retry-after') ? ` Retry-After: ${r.headers.get('retry-after')}` : ''}`);
    if (i === 6) attempts.push(`body: ${JSON.stringify(r.body)}`);
  }
  record('5. A sixth login attempt within a minute gets 429',
    attempts.slice(0, 5).every((x) => x.endsWith('401')) && /attempt 6: 429 Retry-After: \d+/.test(attempts[5]), attempts);

  // (6) Redis stopped -> API still 200 and /health/ready = degraded.
  sh('docker compose stop redis');
  const t6 = await http('GET', '/api/v1/tickets', { token: tokens.acmeAgent });
  const h6 = await http('GET', '/health/ready');
  sh('docker compose start redis');
  const back = await waitFor(async () => (await http('GET', '/health/ready')).body.status === 'ok', 20000, 500);
  record('6. With Redis stopped the API still returns 200 and /health/ready shows degraded',
    t6.status === 200 && h6.body.status === 'degraded', [
      'docker compose stop redis',
      `GET /api/v1/tickets -> ${t6.status} in ${t6.ms} ms, X-Cache: ${t6.headers.get('x-cache')}`,
      `GET /health/ready -> ${h6.status} ${JSON.stringify(h6.body)}`,
      `docker compose start redis -> ready again: ${Boolean(back)}`,
    ]);

  // (7) FAIL_NOTIFY=true -> failed event ends up in ticket.events.dlq.
  const since7 = new Date(Date.now() - 30000).toISOString();
  sh('docker compose up -d notification-service', { FAIL_NOTIFY: 'true' });
  await waitFor(() => logLines('notification-service', since7).find((l) => l.msg === 'notification-service started' && l.failNotify === true), 30000, 500);
  await sleep(3000); // let the consumer join its group
  const s7 = await http('PATCH', `/api/v1/tickets/${ticket._id}/status`, { token: tokens.acmeAgent, body: { status: 'resolved' } });
  const failEvent = await auditEvent(tokens.acmeAdmin, ticket._id, 'ticket.status_changed', (e) => e.payload.to === 'resolved');
  const consumer = kafka.consumer({ groupId: `deskflow-demo-dlq-${Date.now()}` });
  await consumer.connect();
  await consumer.subscribe({ topic: 'ticket.events.dlq', fromBeginning: true });
  let dlqMessage = null;
  consumer.run({ eachMessage: async ({ message, partition }) => {
    const value = JSON.parse(message.value.toString());
    if (value.ticketId === ticket._id && value.payload?.to === 'resolved') dlqMessage = { partition, offset: message.offset, value };
  } });
  await waitFor(() => dlqMessage, 40000, 500);
  await consumer.disconnect();
  const attemptsLogged = logLines('notification-service', since7).filter((l) => l.ticketId === ticket._id && /attempt failed/.test(l.msg)).length;
  sh('docker compose up -d notification-service', { FAIL_NOTIFY: 'false' });
  record('7. With FAIL_NOTIFY=true a failed event ends up in ticket.events.dlq',
    s7.status === 200 && Boolean(dlqMessage) && attemptsLogged === 4, [
      'FAIL_NOTIFY=true docker compose up -d notification-service',
      `PATCH status in_progress->resolved -> ${s7.status}, eventId ${failEvent?.eventId}`,
      `Failed attempts logged: ${attemptsLogged} (1 try + 3 retries)`,
      `DLQ message (partition ${dlqMessage?.partition}, offset ${dlqMessage?.offset}):`,
      JSON.stringify(dlqMessage?.value),
      'notification-service restarted with FAIL_NOTIFY=false',
    ]);

  // (8) Extra: server restart -> sockets reconnect, rejoin rooms, fresh snapshot by ack.
  const acksBefore = customer.syncAcks.length;
  sh('docker compose restart api');
  const resync = await waitFor(() => customer.syncAcks.length > acksBefore && customer.syncAcks.at(-1), 60000, 200);
  const sinceComment = Date.now();
  const cm = await http('POST', `/api/v1/tickets/${ticket._id}/comments`, { token: tokens.acmeAgent, body: { body: 'We are on it - after restart' } });
  const commentEv = await waitFor(() => customer.events.find((e) => e.event === 'comment:added' && e.at >= sinceComment), 3000, 20);
  record('8. Extra: after an API restart the client reconnects, rejoins its ticket room and gets a fresh snapshot by ack',
    Boolean(resync?.ack.ok) && resync.ack.openTickets.length === 1 && Boolean(commentEv), [
      'docker compose restart api',
      `sync ack after reconnect: ok=${resync?.ack.ok}, tickets=${resync?.ack.tickets.length}, rejoined open tickets=${resync?.ack.openTickets.length}, status in snapshot=${resync?.ack.openTickets[0]?.ticket.status}`,
      `POST comment after restart -> ${cm.status}; customer received comment:added: ${Boolean(commentEv)}`,
    ]);

  [customer, agent, globex].forEach((c) => c.socket.close());
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} steps passed`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((err) => {
  console.error('Demo crashed:', err);
  process.exit(1);
});

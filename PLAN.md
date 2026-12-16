# DeskFlow – Build Plan and Checklist

Source of truth: `AWT_Lab_Assignment_3.pdf`. An item is ticked only after it was run and verified.

## Environment
- [ ] Node 22 (host has Node 24; the API and consumers run on `node:22` inside Docker)
- [ ] Docker Desktop running
- [ ] Git available

## 1. REST API and Authentication
- [ ] API under `/api/v1` with tenants, users, tickets, comments (+ audit, stats)
- [ ] Correct HTTP methods and status codes (200/201/204/400/401/403/404/409/429)
- [ ] Input validation with zod
- [ ] One JSON error format everywhere (incl. unknown routes and bad JSON)
- [ ] Company registration creates tenant + first admin
- [ ] Login returns short-lived JWT access token + refresh token
- [ ] Refresh token rotates, stored hashed, invalid after logout and after reuse
- [ ] Passwords hashed with bcrypt
- [ ] Roles admin / agent / customer; customer sees only own tickets (ownership check)
- [ ] Ticket: title, description, priority (low/medium/high), assignee, status
- [ ] Status flow open → in_progress → resolved → closed; anything else 409
- [ ] Comments on tickets
- [ ] Filtering by status / priority / assignee + pagination

## 2. Multi-Tenancy
- [ ] Every document carries tenantId
- [ ] tenantId only from verified token (never from body)
- [ ] Enforced in ONE Mongoose plugin using AsyncLocalStorage context
- [ ] Query without tenant context fails (except explicit system cases like login)
- [ ] Unique compound index (tenantId, number); number generated atomically
- [ ] Cross-tenant read/update/delete returns 404
- [ ] `tenantTest.js` proves it

## 3. Socket.IO
- [ ] JWT checked in handshake, invalid tokens rejected
- [ ] Rooms tenant:<id>, ticket:<id>, per-user and staff rooms
- [ ] Ownership check before joining a ticket room
- [ ] ticket:created, ticket:updated, comment:added (customers only for own tickets)
- [ ] ticket:typing indicator
- [ ] online-agents presence per tenant
- [ ] Rejoin + fresh snapshot by acknowledgement after reconnect / server restart
- [ ] Minimal HTML/JS test page: Acme customer, Acme agent, Globex agent side by side

## 4. Redis
- [ ] Cache GET /tickets (key = tenant + query string + customer user id) TTL 60s
- [ ] Cache GET /stats TTL 60s
- [ ] X-Cache HIT / MISS header
- [ ] Invalidate on every write
- [ ] Login limit 5/min per IP+email; 6th → 429 + Retry-After
- [ ] Redis stopped: API still works, no hanging (timeouts, no offline queue, cache bypass)

## 5. Kafka
- [ ] Topic ticket.events, 3 partitions, key = ticketId
- [ ] Events ticket.created, ticket.status_changed, comment.added with eventId, type, tenantId, ticketId, occurredAt, payload
- [ ] Request still succeeds quickly when Kafka is down
- [ ] notification-service: separate process, own consumer group, idempotent by eventId (unique index)
- [ ] notification-service: 3 retries with back-off, then ticket.events.dlq; FAIL_NOTIFY=true forces failure
- [ ] audit-service: separate process, own consumer group, stores in auditLogs without duplicates
- [ ] GET /api/v1/audit admin only, tenant-scoped, paginated

## 6. Health, Docs, Setup
- [ ] GET /health/live and /health/ready (Redis/Kafka down = degraded, Mongo down = down)
- [ ] Structured request logs (pino) with correlation id
- [ ] docs/architecture.drawio + PNG + PDF, every arrow labelled with protocol
- [ ] README starts system in ≤ 5 commands
- [ ] docker-compose.yml, .env.example, .gitignore
- [ ] Seed: Acme + Globex, each 1 admin, 2 agents, 2 customers, 5 tickets
- [ ] Postman collection exported and passing in Newman
- [ ] All versions pinned exactly (no ^ or ~)

## Acceptance demo (scripts/demo.js)
- [ ] 1. Customer creates ticket → Acme agent gets ticket:created < 1 s, Globex agent gets nothing
- [ ] 2. Agent changes status → customer gets ticket:updated, one email logged, resent event logs no second email
- [ ] 3. GET /tickets: MISS → HIT → MISS after update
- [ ] 4. Globex admin requesting Acme ticket id → 404
- [ ] 5. 6th login attempt within a minute → 429
- [ ] 6. Redis stopped → API 200, /health/ready degraded
- [ ] 7. FAIL_NOTIFY=true → failed event in ticket.events.dlq

## Submission
- [ ] Git repo with meaningful commits (never commit .env)
- [ ] Fresh clone test following only the README
- [ ] Report DOCX + PDF with cover, diagram, setup, six sections, evidence
- [ ] SCREENSHOTS_TODO.md for the Postman screenshots
- [ ] VIVA_NOTES.md

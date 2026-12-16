# DeskFlow – Build Plan and Checklist

Source of truth: `AWT_Lab_Assignment_3.pdf`. An item is ticked only after it was run and verified.

## Environment
- [x] Node 22 (host default is Node 24; API/consumers run on `node:22.12.0` in Docker; host checks were run with a portable Node 22.24.0)
- [x] Docker Desktop running
- [x] Git available

## 1. REST API and Authentication
- [x] API under `/api/v1` with tenants, users, tickets, comments (+ audit, stats)
- [x] Correct HTTP methods and status codes (200/201/204/400/401/403/404/409/429)
- [x] Input validation with zod
- [x] One JSON error format everywhere (incl. unknown routes and bad JSON)
- [x] Company registration creates tenant + first admin
- [x] Login returns short-lived JWT access token + refresh token
- [x] Refresh token rotates, stored hashed, invalid after logout and after reuse
- [x] Passwords hashed with bcrypt
- [x] Roles admin / agent / customer; customer sees only own tickets (ownership check)
- [x] Ticket: title, description, priority (low/medium/high), assignee, status
- [x] Status flow open → in_progress → resolved → closed; anything else 409
- [x] Comments on tickets
- [x] Filtering by status / priority / assignee + pagination

## 2. Multi-Tenancy
- [x] Every document carries tenantId
- [x] tenantId only from verified token (never from body)
- [x] Enforced in ONE Mongoose plugin using AsyncLocalStorage context
- [x] Query without tenant context fails (except explicit system cases like login)
- [x] Unique compound index (tenantId, number); number generated atomically
- [x] Cross-tenant read/update/delete returns 404
- [x] `tenantTest.js` proves it

## 3. Socket.IO
- [x] JWT checked in handshake, invalid tokens rejected
- [x] Rooms tenant:<id>, ticket:<id>, per-user and staff rooms
- [x] Ownership check before joining a ticket room
- [x] ticket:created, ticket:updated, comment:added (customers only for own tickets)
- [x] ticket:typing indicator
- [x] online-agents presence per tenant
- [x] Rejoin + fresh snapshot by acknowledgement after reconnect / server restart
- [x] Minimal HTML/JS test page: Acme customer, Acme agent, Globex agent side by side

## 4. Redis
- [x] Cache GET /tickets (key = tenant + query string + customer user id) TTL 60s
- [x] Cache GET /stats TTL 60s
- [x] X-Cache HIT / MISS header
- [x] Invalidate on every write
- [x] Login limit 5/min per IP+email; 6th → 429 + Retry-After
- [x] Redis stopped: API still works, no hanging (timeouts, no offline queue, cache bypass)

## 5. Kafka
- [x] Topic ticket.events, 3 partitions, key = ticketId
- [x] Events ticket.created, ticket.status_changed, comment.added with eventId, type, tenantId, ticketId, occurredAt, payload
- [x] Request still succeeds quickly when Kafka is down
- [x] notification-service: separate process, own consumer group, idempotent by eventId (unique index)
- [x] notification-service: 3 retries with back-off, then ticket.events.dlq; FAIL_NOTIFY=true forces failure
- [x] audit-service: separate process, own consumer group, stores in auditLogs without duplicates
- [x] GET /api/v1/audit admin only, tenant-scoped, paginated

## 6. Health, Docs, Setup
- [x] GET /health/live and /health/ready (Redis/Kafka down = degraded, Mongo down = down)
- [x] Structured request logs (pino) with correlation id
- [x] docs/architecture.drawio + PNG + PDF, every arrow labelled with protocol
- [x] README starts system in ≤ 5 commands
- [x] docker-compose.yml, .env.example, .gitignore
- [x] Seed: Acme + Globex, each 1 admin, 2 agents, 2 customers, 5 tickets
- [x] Postman collection exported and passing in Newman
- [x] All versions pinned exactly (no ^ or ~)

## Acceptance demo (scripts/demo.js)
- [x] 1. Customer creates ticket → Acme agent gets ticket:created < 1 s, Globex agent gets nothing
- [x] 2. Agent changes status → customer gets ticket:updated, one email logged, resent event logs no second email
- [x] 3. GET /tickets: MISS → HIT → MISS after update
- [x] 4. Globex admin requesting Acme ticket id → 404
- [x] 5. 6th login attempt within a minute → 429
- [x] 6. Redis stopped → API 200, /health/ready degraded
- [x] 7. FAIL_NOTIFY=true → failed event in ticket.events.dlq

## Submission
- [x] Git repo with meaningful commits (never commit .env) – push to GitHub still to do by student
- [x] Fresh clone test following only the README
- [x] Report DOCX + PDF with cover, diagram, setup, six sections, evidence (Postman screenshots still to add by student)
- [x] SCREENSHOTS_TODO.md for the Postman screenshots
- [x] VIVA_NOTES.md

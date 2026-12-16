# DeskFlow – Viva Notes

Simple notes to explain the project. Read the "flow of a request" first, then the questions.

## 1. The flow of one request through the layers

Example: an agent calls `PATCH /api/v1/tickets/:id/status` with `{ "status": "in_progress" }`.

1. **app.js** – `requestLogger` gives the request a correlation id (`X-Request-Id`) and will log one JSON line at the end.
   `express.json()` parses the body (bad JSON → 400 `INVALID_JSON`).
2. **routes/index.js** – the route says: you must be logged in (`authenticate`), you must be admin or agent
   (`authorize('admin','agent')`), and the body must match the zod schema `changeStatus`.
3. **middleware/auth.js** – checks the JWT. Puts `{ tenantId, userId, role, requestId }` into AsyncLocalStorage.
   From now on, everything in this request "knows" the tenant without passing it around.
4. **middleware/validate.js** – zod checks params and body; errors → 400 `VALIDATION_ERROR`. Clean values go to `req.valid`.
5. **controllers/ticketController.js** – only calls `ticketService.changeStatus(user, id, status)` and sends the result.
6. **services/ticketService.js** – business rules: find the ticket (customers only their own), check the workflow
   (open → in_progress → resolved → closed, else 409), update with a condition so two agents cannot both win.
7. **models + plugins/tenantPlugin.js** – every Mongoose query gets `{ tenantId }` added automatically.
8. **afterWrite()** in the service – clears the Redis cache of the tenant, emits `ticket:updated` over Socket.IO,
   publishes `ticket.status_changed` to Kafka (fire-and-forget).
9. **middleware/errorHandler.js** – if anything threw, it becomes `{ error: { code, message, details, requestId } }`.
10. Kafka → **notification-service** logs one email to the customer; **audit-service** stores the event in `auditLogs`.

## 2. Each design decision (short)

| Decision | Why |
|---|---|
| Layers routes → controllers → services → models | Each file has one job; rules are in services so sockets and HTTP can reuse them. |
| tenantId only from the JWT | The client can lie in the body; the token is signed by us. Bodies are strict, so `tenantId` in a body → 400. |
| One Mongoose plugin + AsyncLocalStorage | Isolation in one place, nobody can forget it. Missing context → the query throws (fail closed). |
| Cross-tenant → 404 (not 403) | For you, that record does not exist. Also hides that the id is valid. |
| Counter with `$inc` + unique `{tenantId, number}` | `$inc` is atomic → no duplicate numbers; the index is the safety net. Each tenant has its own #1. |
| Access token 15 min, refresh token rotates | Short access token limits damage if stolen. Refresh works once; reuse of an old one = theft → revoke all sessions. |
| Refresh token stored as SHA-256 hash | DB leak gives no usable tokens. Random 48 bytes, so fast hash is safe and can be looked up by index. |
| bcrypt for passwords | Slow on purpose, with salt, so password guessing is expensive. |
| One error format | Clients parse errors one way; `requestId` links an error to the server log. |
| Rooms tenant/staff/user/ticket | Server chooses rooms from the token. Ticket events go to staff + owner + ticket room, never the whole tenant, so customers see only their own tickets. |
| Ownership check before `ticket:join` | Otherwise any user could join any ticket room by guessing ids. |
| `sync` with acknowledgement | After reconnect, one round-trip rejoins rooms and returns a fresh snapshot. |
| Cache key = tenant + (staff or user id) + sorted query | No mixing of tenants; customers never see another customer's cached list. |
| Invalidate the whole tenant on writes | Simple and always correct; writes are rare compared to reads. |
| `disableOfflineQueue`, timeouts, cache bypass | A dead Redis must not make requests hang. |
| Rate limiter fails open | If Redis is down, users can still log in (availability over strictness for that time). |
| Kafka key = ticketId | Same key → same partition → events of one ticket stay in order. Different tickets spread over 3 partitions. |
| Fire-and-forget publish | API answers fast even if Kafka is down. Trade-off: event can be lost → fix would be an outbox table. |
| Idempotent consumer (unique eventId) | Kafka is at-least-once; duplicates happen. The unique index lets only the first insert win. |
| Retries with back-off, then DLQ | Temporary errors get a second chance; permanent ones are parked, not blocking the partition. |
| Separate consumer groups | Each service gets every event and can fail or scale alone. |
| Health: Redis/Kafka down = degraded | API still works without them; only MongoDB down = 503 down. |
| Correlation id in logs and Kafka headers | Follow one request from API to both consumers. |

## 3. Likely viva questions

**Where is tenant isolation enforced?** In `src/plugins/tenantPlugin.js`. Pre-hooks on every query, aggregate, validate and insertMany add or stamp `tenantId`.

**What if a developer writes `Ticket.find()` in a new place?** It still gets `{ tenantId }` added. If there is no context (e.g. a script), it throws "Tenant context missing".

**How does the plugin know the tenant?** `middleware/auth.js` runs `runWithContext({ tenantId, ... }, next)` with AsyncLocalStorage (`src/context/tenantContext.js`). Node keeps that value for all async code started from that request.

**How do login and consumers work without a token?** They open the context explicitly: login finds the tenant by slug and runs `withTenant(tenant._id, ...)`; consumers use the event's `tenantId`. Only the refresh-token lookup uses `runAsSystem()`.

**Why is the Mongoose query lazy a problem?** A query runs when awaited. `withTenant` calls `.exec()` inside the context so the query runs while the tenant is set (this was a real bug found while building).

**How do you prove isolation?** `scripts/tenantTest.js`: Globex admin uses Acme ids → 404 for read/update/delete/comments/users; plus database checks (no context → error, Globex context finds nothing).

**Why 404 and not 403?** 403 says "exists but not yours", which leaks information. 403 is used for role rules (customer calling an admin endpoint).

**How does refresh token rotation work?** `authService.refresh`: atomically mark the token revoked (`rotated`) and issue a new pair. Old token used again → `TOKEN_REUSED`, all sessions revoked. Logout marks it `logout`.

**Why not store refresh tokens as JWTs?** Random tokens in the DB can be revoked; a JWT is valid until it expires.

**What does the status workflow look like in code?** `NEXT_STATUS` map in `models/Ticket.js`; `changeStatus` in `services/ticketService.js` compares and returns 409.

**How are customers limited?** `ownershipFilter(user)` adds `createdBy: user.id` for customers in every ticket/comment query and in socket joins.

**Why is the ticket number atomic?** `Counter.next()` uses `findOneAndUpdate` with `$inc` (one atomic operation in MongoDB). The unique index `{ tenantId, number }` rejects any duplicate.

**How does the socket handshake work?** `io.use()` in `src/sockets/index.js` verifies `socket.handshake.auth.token`; failure → `connect_error: UNAUTHORIZED`.

**How does a customer get only their own events?** Events go to `staff:<tenant>`, `user:<ownerId>` and `ticket:<id>`. A customer is only in their own user room and in ticket rooms that passed the ownership check.

**What happens after a server restart?** Socket.IO reconnects by itself. On `connect` the client emits `sync` with its open ticket ids; the ack returns a fresh snapshot and the server has rejoined the rooms. Shown by step 8 of `demo.js`.

**Cache key and invalidation?** `cacheService.ticketsKey`: `cache:tickets:<tenant>:<staff|user:id>:<sorted query>`. `invalidateTenant` deletes all those keys + stats after every write (`afterWrite`).

**What happens when Redis is stopped?** `client.isReady` is false → `safe()` throws at once → cache returns BYPASS, rate limiter allows the login. Ready endpoint says degraded. Nothing waits.

**How does the rate limit work?** `INCR` the key `rl:login:<ip>:<email>`, `EXPIRE 60 NX` sets the window on the first attempt, `TTL` gives Retry-After. Count > 5 → 429.

**Why 3 partitions and key = ticketId?** Parallelism (up to 3 consumers per group) while keeping per-ticket order.

**What if Kafka is down when a ticket is created?** The request still returns 201 quickly; the event is not published (logged as a warning). Improvement: transactional outbox.

**How is notification idempotent?** `Notification` model has unique `eventId`. First `create` wins; a duplicate gets error 11000 → "Duplicate event ignored".

**How do retries and DLQ work?** `notificationService.js`: 1 try + 3 retries, waits 500 ms, 1 s, 2 s, then sends the event with a `failure` field to `ticket.events.dlq`. `FAIL_NOTIFY=true` makes `sendEmail` throw.

**How is audit not duplicated?** `updateOne({ eventId }, { $setOnInsert: ... }, { upsert: true })` + unique index on `eventId`.

**Why two consumer groups?** In one group, each message goes to only one member. Two groups = both services get every event.

**Difference between live and ready?** Live: process is up. Ready: can serve traffic (checks MongoDB, Redis, Kafka).

**What is the correlation id?** A UUID per request (`X-Request-Id`), in every log line of that request, in error bodies and in the Kafka header so consumer logs show it.

**Why Express 5?** Async errors in handlers go to the error handler automatically (no try/catch in controllers).

**How do you run everything?** README: clone, cd, `cp .env.example .env`, `docker compose up -d --build`, `docker compose exec api npm run seed`.

## 4. Where each feature lives

| Feature | File |
|---|---|
| Express app, middleware order | `src/app.js` |
| Server start (HTTP + Socket.IO) | `src/server.js` |
| All routes, roles, schemas | `src/routes/index.js` |
| zod schemas | `src/validators/schemas.js` |
| JWT auth + tenant context | `src/middleware/auth.js`, `src/context/tenantContext.js` |
| Tenant plugin | `src/plugins/tenantPlugin.js` |
| Error format, 404 route | `src/middleware/errorHandler.js` |
| Correlation id + request log | `src/middleware/requestLogger.js`, `src/utils/logger.js` |
| Register, login, refresh, logout | `src/services/authService.js`, `src/utils/tokens.js`, `src/models/RefreshToken.js` |
| Users | `src/services/userService.js` |
| Tickets, status flow, stats, afterWrite | `src/services/ticketService.js`, `src/models/Ticket.js` |
| Ticket numbers | `src/models/Counter.js` |
| Comments | `src/services/commentService.js` |
| Cache | `src/services/cacheService.js`, `src/infra/redis.js` |
| Login rate limit | `src/middleware/loginRateLimit.js` |
| Kafka producer | `src/services/eventService.js`, `src/infra/kafka.js` |
| notification-service | `src/consumers/notificationService.js`, `src/models/Notification.js` |
| audit-service + API | `src/consumers/auditService.js`, `src/services/auditService.js`, `src/models/AuditLog.js` |
| Socket.IO | `src/sockets/index.js`, `src/sockets/realtime.js` |
| Socket test page | `public/socket-test.html` |
| Health | `src/services/healthService.js`, `src/controllers/healthController.js` |
| Seed / tenant test / demo | `scripts/seed.js`, `scripts/tenantTest.js`, `scripts/demo.js` |
| Docker | `docker-compose.yml`, `Dockerfile` |

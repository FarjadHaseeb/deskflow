# DeskFlow – Multi-Tenant Support-Ticket SaaS Backend

AWT (CSC337) Lab Assignment 3 · Irtaza Rehman · SP24-BCS-029 · BCS-6A

DeskFlow lets many companies (tenants) manage support tickets on one shared backend.
It uses Node.js 22, Express 5, MongoDB/Mongoose, Socket.IO 4.8, Redis 7 and Apache Kafka 3.9,
all started with Docker Compose.

![Architecture](docs/architecture.png)

## Start the whole system (5 commands)

You need Docker Desktop and Git. Run these from a terminal (PowerShell, cmd or bash):

```
git clone <repository-url> deskflow
cd deskflow
cp .env.example .env
docker compose up -d --build
docker compose exec api npm run seed
```

On Windows `cmd`, use `copy .env.example .env` for the second command.

The API is now on http://localhost:3000 and the Socket.IO test page is on
http://localhost:3000/socket-test.html. `docker compose ps` should show mongo, redis, kafka,
api, notification-service and audit-service running (kafka-init exits after creating the topics).

### Seeded logins (password for all: `Password123!`)

| Tenant slug | Admin | Agents | Customers |
|---|---|---|---|
| `acme` | admin@acme.test | agent1@acme.test, agent2@acme.test | customer1@acme.test, customer2@acme.test |
| `globex` | admin@globex.test | agent1@globex.test, agent2@globex.test | customer1@globex.test, customer2@globex.test |

Each tenant also has 5 tickets. Login body: `{ "tenant": "acme", "email": "...", "password": "..." }`.

## Run the checks

```
docker compose exec api npm run test:tenant      # tenant isolation proof (runs inside the container)
npm ci                                           # once, on the host (Node 22+), for the next two
npm run newman                                   # Postman collection with Newman
npm run demo                                     # the 7 acceptance-demo steps (+ reconnect check)
```

The demo stops/starts Redis and restarts containers itself, so run it on the host, not in a container.
Run the seed again (`docker compose exec api npm run seed`) to reset the data.

## API (base path `/api/v1`)

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | /tenants | public | company sign-up: creates tenant + first admin, returns tokens |
| POST | /auth/login | public | 5 attempts / minute per IP + email, then 429 + Retry-After |
| POST | /auth/refresh | public | rotates the refresh token; reuse of an old one revokes all sessions |
| POST | /auth/logout | logged in | revokes the refresh token (204) |
| GET | /auth/me | logged in | the claims from the token |
| GET, PATCH | /tenants/me | logged in / admin | own tenant |
| GET | /users | admin, agent | `?role=&page=&limit=` |
| POST, PATCH, DELETE | /users, /users/:id | admin | user management |
| GET | /tickets | all | `?status=&priority=&assignee=&page=&limit=`; customers see only their own; X-Cache header |
| POST | /tickets | all | `{ title, description, priority }` |
| GET, PATCH | /tickets/:id | all (customers: own, title/description only) | |
| PATCH | /tickets/:id/status | admin, agent | open → in_progress → resolved → closed, anything else 409 |
| DELETE | /tickets/:id | admin | |
| GET, POST | /tickets/:id/comments | all (customers: own tickets) | |
| GET | /stats | admin, agent | ticket counts per status; X-Cache header |
| GET | /audit | admin | events stored by audit-service, paginated |
| GET | /health/live, /health/ready | public | ready: `ok`, `degraded` (Redis/Kafka down) or `down` (MongoDB down, 503) |

Every error looks the same:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed",
             "details": [{ "field": "body.title", "message": "..." }], "requestId": "..." } }
```

## Socket.IO

Connect with `io('http://localhost:3000', { auth: { token: '<accessToken>' } })`.

| Direction | Event | Meaning |
|---|---|---|
| server → client | `ticket:created`, `ticket:updated`, `comment:added` | sent to staff of the tenant + the owning customer + sockets that opened the ticket |
| server → client | `presence:agents` | online agents of the tenant |
| client → server (ack) | `ticket:join` `{ ticketId }` | ownership check, then join `ticket:<id>`; ack has ticket + comments |
| client → server | `ticket:typing` `{ ticketId, isTyping }` | relayed to the ticket room |
| client → server (ack) | `sync` `{ openTicketIds }` | after (re)connect: rejoin rooms and get a fresh snapshot |

## Kafka

* `ticket.events` (3 partitions, key = ticketId): `ticket.created`, `ticket.status_changed`, `comment.added`.
  Each event: `eventId, type, tenantId, ticketId, occurredAt, payload`.
* `notification-service` (own consumer group) logs one "email" per eventId, retries 3 times with back-off,
  then writes to `ticket.events.dlq`. Force failures with:
  `FAIL_NOTIFY=true docker compose up -d notification-service` (PowerShell: `$env:FAIL_NOTIFY="true"; docker compose up -d notification-service`).
* `audit-service` (own consumer group) stores every event once in `auditLogs`.

Watch them with `docker compose logs -f notification-service audit-service`.

## Project layout

```
src/
  server.js, app.js          entry point, Express app
  routes/ controllers/ services/ models/   the layers
  plugins/tenantPlugin.js    the one place where tenant isolation is enforced
  context/tenantContext.js   AsyncLocalStorage request context
  middleware/                auth, validation, rate limit, logging, error handler
  sockets/                   Socket.IO server and room helpers
  consumers/                 notification-service and audit-service processes
  infra/                     MongoDB, Redis and Kafka clients
scripts/  seed.js, tenantTest.js, demo.js
public/socket-test.html      three side-by-side socket clients
postman/                     collection + environment
docs/                        architecture.drawio + PNG + PDF
report/                      Word and PDF report
```

## Stop / clean up

```
docker compose down       # stop
docker compose down -v    # stop and delete the MongoDB volume
```

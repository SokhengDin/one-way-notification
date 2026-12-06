# one-way-notification

Send email, SMS and Telegram notifications from your own systems through one
API, with templates, provider failover, retries and an ops dashboard.

| Path              | What                                                     |
| ----------------- | -------------------------------------------------------- |
| `apps/server`     | API + delivery worker (Bun, Effect)                      |
| `apps/web`        | Ops dashboard (Next.js)                                  |
| `packages/schema` | Shared API contract (`@repo/schema`)                     |

## Run with Docker

```bash
cp .env.example .env              # set DB_PASS, PROVIDER_SECRET_KEY, SESSION_SECRET, ADMIN_*
docker compose up -d --build
```

| Service     | Container            | Notes                                            |
| ----------- | -------------------- | ------------------------------------------------ |
| `backend`   | `own-api:3000`       | runs migrations on start, worker in-process      |
| `dashboard` | `own-dashboard:3000` | sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`    |

No host ports are published. Both containers join the external Docker network
`proxy_network` (`docker network create proxy_network` once), and your proxy or
tunnel reaches them by container name.

Brand assets (logos, icons, email headers) are stored in
[file-vault](https://github.com/SokhengDin/one-way-file-service): set
`FILE_VAULT_URL` and `FILE_VAULT_API_KEY` (a file-vault API key with scopes
`files:read files:write files:delete spaces:manage`). The API creates a
`one-way-notification` space on first upload, or uses `FILE_VAULT_SPACE_ID`.
Without them it still runs, but asset uploads answer 503. Assets uploaded
before this was added stay in Postgres until you run
`docker compose exec backend bun db/move-assets-to-file-vault.ts`.

Postgres is not started by default: `DB_HOST=host.docker.internal` reaches a
database on the Docker host. To run one in compose, uncomment `postgres` (and
`depends_on` under `backend`) in `docker-compose.yml` and set `DB_HOST=postgres`.
Mailpit (test SMTP inbox) and an extra delivery worker are there too, commented out.

Serving the dashboard over plain HTTP? Set `COOKIE_SECURE=false`, or the
browser drops the session cookie. Behind HTTPS leave it `true`.

Build one image on its own (always from the repo root):

```bash
docker build -f apps/server/Dockerfile -t one-way-notification-api       .
docker build -f apps/web/Dockerfile    -t one-way-notification-dashboard .
```

## Connect an external system

1. In the dashboard, **External systems → New system**, then **Create key**.
   The server generates the key (`ownk_…`) and shows it once; only a hash is
   stored. A system can hold several keys, each with an optional expiry, and
   any of them can be revoked at once. The page also shows when each key was
   last used.
2. Add templates for the system's events (Templates).
3. The system sends with its key and names the recipient by **its own user
   id**. The first send creates the user here; later sends update the
   contacts given (`null` removes one).

```bash
curl -X POST "$PUBLIC_URL/api/notification" \
  -H "X-Api-Key: $NOTIFY_API_KEY" -H "Content-Type: application/json" \
  -d '{
    "event_type": "order.shipped",
    "recipient": { "external_user_id": "user-1001", "email": "dara@example.com", "phone": "+33612345678" },
    "payload": { "name": "Dara", "order_id": "A-1042" },
    "idempotency_key": "A1042"
  }'
```

Users can also be synced ahead of time with
`PUT /api/external-user/<external_user_id>` and the same key. With a key,
`external_system_id` comes from the key, and `user_id` (our id) only reaches
users linked to that system. Keys that existed before migration
`008_api_keys.sql` keep working: they were carried over as hashes.

## Run locally

```bash
bun install
cp apps/server/.env.example apps/server/.env
bun run migrate
bun run dev:server                # API on :3000
PORT=3001 bun run dev:web         # dashboard on :3001
```

| Script                                | What                                          |
| ------------------------------------- | --------------------------------------------- |
| `bun run test`                        | server tests                                  |
| `bun run typecheck`                   | server typecheck                              |
| `bun run seed:demo`                   | demo systems, templates and users (dev only)  |
| `bun run admin:create -- you@x.com`   | create or reset an administrator              |
| `bun run file-vault:fake`             | in-memory file-vault on :3301 for local dev   |
| `bun run assets:move-to-file-vault`   | move assets still in Postgres to file-vault   |
| `bun run bench`                       | delivery throughput benchmark                 |

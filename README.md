# Talos

Ship what your AI builds. Users connect Claude, ChatGPT, Cursor or any MCP client to Talos;
their AI builds an app and ships it to `https://<slug>.talos.buzee.net`. Each app gets its own
Postgres database and "Sign in with Talos" for its users, and its launch is posted to a social feed.

## Architecture

```
            nginx (443, wildcard cert)  talos.buzee.net + *.talos.buzee.net
                         │
               Node router :3040  (src/server.js) ── picks by Host header
         ┌───────────────┴──────────────────┐
  platform (talos.buzee.net)          apps (<slug>.talos.buzee.net, src/proxy.js)
  - web UI  (public/)                 - static apps: served from /var/lib/talos/apps/<slug>/static
  - REST    /api/*                    - server apps: proxied to container 127.0.0.1:<port>
  - MCP     /mcp  (Streamable HTTP)   - sleeping apps are woken on request (scale to zero)
  - OAuth   /oauth/*, /.well-known/*  - /__talos/login|logout|me|callback (app user auth)
  - /connect (app sign-in consent)
                         │
     deployer (src/services/apps.js): detect runtime → docker build → run → health check → swap
                         │
   docker network talos-net:  talos-pg (postgres:15, one DB + role per app)  talos-app-<slug>-<deployId>
```

| Piece | Where |
|---|---|
| Platform DB (users, apps, posts…) | `talos` database inside the `talos-pg` container (127.0.0.1:5433) |
| App databases | `app_<slug>` in `talos-pg`, owned by role `app_<slug>`, no cross-app CONNECT |
| App source workspace | `/var/lib/talos/apps/<slug>/source` |
| Service | `systemctl status talos` (deploy/talos.service, runs in the `docker` group) |
| nginx | `/etc/nginx/sites-available/talos` (deploy/nginx.conf) |
| TLS | `/etc/letsencrypt/live/talos.buzee.net` (wildcard, DNS-01 via scripts/acme-*.sh hooks, auto-renews) |
| DNS | `talos` + `*.talos` A records at GoDaddy (scripts/dns.js) |

## Runtime detection (src/services/runtime.js)

1. `Dockerfile` → built as is
2. `package.json` with `start` (or `server.js`) → Node container
3. `package.json` with only `build` → built in a throwaway container, output served statically
4. `requirements.txt` / `main.py` / `app.py` → Python container (uvicorn / gunicorn / python)
5. `index.html` → static, no container

`talos.json` overrides: `{"runtime","build","start","output"}`. Containers must listen on `$PORT` (3000).
Injected env: `PORT`, `DATABASE_URL`, `TALOS_APP_SLUG`, `TALOS_APP_URL`, `TALOS_PLATFORM_URL`, and user env vars.

## App user identity

Visitors click `/__talos/login` → consent at talos.buzee.net/connect → one-time code → host-only
`__talos` cookie on the app's subdomain. The router strips that cookie and any client-sent
`X-Talos-*` headers, then injects `X-Talos-User-Id`, `X-Talos-Username`, `X-Talos-Display-Name`.
`GET /__talos/me` works for static apps.

## Limits (.env)

`APP_MEMORY=256m`, `APP_CPUS=0.5`, `IDLE_MINUTES=30` (scale to zero), `MAX_APPS_PER_USER=5`,
`MIN_FREE_DISK_GB=1.5` (builds are refused below this). One build runs at a time.

## Operations

```sh
sudo systemctl restart talos           # after code changes
journalctl -u talos -f                 # platform logs
docker ps --filter label=talos.app     # running apps
node scripts/dns.js --check            # verify DNS records
```

# Omatko Głosuj 4.0

## Developing

The app uses PostgreSQL. Start a local database, apply migrations and seed it:

```sh
cp .env.example .env
podman compose -f docker-compose.dev.yml up -d
bun install
bun scripts/migrate.ts
bun run db:seed
```

Then start a development server:

```sh
bun run dev

# or start the server and open the app in a new browser tab
bun run dev -- --open
```

## Building

To create a production version of your app:

```sh
bun run build
```

You can preview the production build with `bun run preview`.

Unit tests run against in-memory Postgres ([PGlite](https://pglite.dev)), so they
need no database server.

## Deployment

The app is served under `https://omatko.pwr.edu.pl/glosuj/` (`base: "/glosuj"` in
`astro.config.mjs`). Locally it is available at `http://localhost:4321/glosuj/`.

### Containers

`docker-compose.yml` (run with Podman) defines `db` (Postgres, data in the
`pgdata` volume) and `app` (the Bun server, published on `127.0.0.1:4321`).

Merging to `main` deploys through `.github/workflows/deploy.yml` on the
self-hosted runner. A deploy never touches the database container: it makes
sure `db` is up and healthy, rebuilds only the app image, applies migrations
with a one-off `podman run` (the old app keeps serving, and a failed migration
fails the job before anything is replaced), then replaces only the app
container. It needs the `POSTGRES_PASSWORD` repository secret, which must stay
the same once the database volume exists.

Do not use `--force-recreate` with podman-compose: it also recreates `db`.

Deploys never seed the database: `scripts/seed-content.ts` is for local
development only (it wipes votes and picks and adds a dev admin). Load
production data by hand. The database port is not published, so use
`podman exec -it omatko-glosuj_db_1 psql -U omatko` for inspection and imports.

### Reverse proxy

- The reverse proxy should forward `/glosuj/` to the app unchanged, e.g. nginx:

  ```nginx
  location /glosuj/ {
    proxy_pass http://127.0.0.1:4321;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
  # live stats use Server-Sent Events: do not buffer them
  location /glosuj/api/stats/events {
    proxy_pass http://127.0.0.1:4321;
    proxy_buffering off;
  }
  ```

- The session cookie is scoped to `/glosuj`, so it is not sent to the rest of
  `omatko.pwr.edu.pl`.
- Use `url()` from `src/lib/url.ts` for every internal link, redirect and fetch
  so the base path is applied.

### Badge QR codes

A badge QR code should encode the login link with the badge code in the URL
fragment:

```
https://omatko.pwr.edu.pl/glosuj/login#<code>
```

The fragment is never sent to the server. The login page reads it, removes it
from the address bar and signs the user in with the normal login form.

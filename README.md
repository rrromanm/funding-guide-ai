# Funding Guide AI

Bachelor's project for **Pangaea Youth Network (PYN)**. It is an internal tool that collects Danish funding calls from public sources and scores how well each one fits PYN with an LLM. PYN admins use it to find, review and track the calls worth applying for.

The user stories it implements are in [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md).

## How it fits together

```
 GitHub Actions (weekly, Mon 05:00 UTC)
 ├─ worker/   Python scrapers ─────────┐  collect calls from DUF, UFSN, SLKS, Horsens Kommune
 └─ api/      npm run score:llm ───────┤  score new calls with Gemini, create notifications
                                       ▼
                               Supabase Postgres  (schema in supabase/migrations/)
                                       ▲
 web/  Next.js admin UI ──►  api/  Express REST API (admin-only, Supabase JWT)
```

| Folder | What it is | Stack |
| --- | --- | --- |
| [`web/`](web) | Admin interface: dashboard, call details, profile, notifications, sources | Next.js 16, React 19, Tailwind, Playwright |
| [`api/`](api) | REST API and the LLM scoring script | Node 24, Express 5, Kysely, zod, Vitest ([details](api/CLAUDE.md)) |
| [`worker/`](worker) | Scrapers and extraction pipeline | Python 3.12, requests, BeautifulSoup, psycopg |
| [`supabase/`](supabase/migrations) | Database migrations | Postgres (Supabase) |
| [`docs/`](docs) | Requirements, LLM scoring design, design system | |

Production runs on Vercel as two services, `web` and `api` (see [`vercel.json`](vercel.json)). `/api/*` routes to the API and everything else goes to the web app.

## Running it locally

You need **Node 24**, **Python 3.12**, a **Supabase project** and a **Gemini API key**. Ask the maintainers for credentials. Never commit `.env` files.

**1. API** (http://localhost:4000, Swagger docs at http://localhost:4000/docs)

```bash
cd api
cp .env.example .env      # fill in SUPABASE_URL, DATABASE_URL, GEMINI_API_KEY
npm install
npm run dev
```

**2. Web** (http://localhost:3000)

```bash
cd web
# .env.local: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY
npm install
npm run dev
```

To sign in, you need a Supabase user with `app_metadata.role = "admin"`. Set it in the Supabase dashboard under Authentication → Users. The API rejects every other user with `403`.

**3. Worker** (optional: scrapes the sources and writes to the database)

```bash
cd worker
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
# .env / environment: DATABASE_URL, GEMINI_API_KEY
python -m scrapers.pipeline.run
cd ../api && npm run score:llm   # score what was collected
```

## Tests

| Part | Command | What it covers |
| --- | --- | --- |
| API | `cd api && npm test` | Routes, auth, scoring logic, LLM retry. Database tests need `DATABASE_URL`. |
| API | `npm run typecheck` | TypeScript |
| Worker | `cd worker && python -m pytest` | Parsing, normalisation, extraction grounding, storage rules |
| Web | `cd web && npm run lint && npm run build` | Lint and production build |
| Web | `npm run test:e2e:public` | Login page and route protection (needs no credentials) |
| Web | `npm run test:e2e` | Full admin flows (needs `E2E_EMAIL` / `E2E_PASSWORD` for an admin user) |

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs all of these except the admin end-to-end tests on every pull request to `main`.

## Data pipeline

[`.github/workflows/pipeline.yml`](.github/workflows/pipeline.yml) runs every Monday and can also be started by hand from the Actions tab (**Run workflow**). It scrapes every source, respects `robots.txt`, then scores new calls and creates a notification for each new relevant one. It needs the `DATABASE_URL` and `GEMINI_API_KEY` repository secrets.

How scoring works, including the prompt, weights and confidence, is described in [`docs/llm-scoring.md`](docs/llm-scoring.md).

## Database changes

Migrations live in [`supabase/migrations/`](supabase/migrations) and are applied with `supabase db push`. After a schema change, regenerate the API's table types with `cd api && npm run db:types`.

# ORBIT — Beyond Intelligence

**An independent intelligent workspace for thinking, building, creating and collaborating.**

ORBIT combines a responsive workspace UI with persistent projects, tasks, notes, conversations, on-demand AI workflows, team workspaces and optional GitHub integration. It is an independent project and is not an official OpenAI product.

## First release capabilities

- **Workspace accounts:** registration, sign-in, signed sessions, password hashing and CSRF protection.
- **Projects & tasks:** create and manage projects, update progress, add tasks and mark tasks complete.
- **Mind:** searchable notes with tags and workspace-level access controls.
- **AI Assistant:** persistent conversations and focused modes for general assistance, planning, code, research, writing and analysis.
- **Studio & Labs:** generate drafts, code briefs, plans and experiments through an OpenAI-compatible Chat Completions endpoint.
- **Agents:** specialized prompt modes that use the configured provider.
- **Automations:** save reusable AI instructions and run them on demand; these are not background schedules.
- **Teams:** create workspaces and join through invitation codes.
- **GitHub:** list authorized repositories and create/update a file by committing through GitHub's Contents API.
- **Deployment:** Flask + SQLite, Docker image, persistent data volume and health endpoint.

Features that require external accounts are intentionally inactive until configured. ORBIT does not simulate AI replies or pretend to have committed files when those integrations are unavailable.

## Run locally

Requires Python 3.10 or later (Python 3.12 recommended).

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Set `ORBIT_SECRET_KEY` in your environment (or `.env` when using Docker) to a long random value. For a quick development run, the app can create a temporary key automatically, but users will be logged out and encrypted integration secrets will become unreadable after a restart unless the key is kept stable.

```bash
export ORBIT_SECRET_KEY="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
python wsgi.py
```

Open <http://127.0.0.1:8000>.

## Run with Docker

```bash
cp .env.example .env
# Edit .env and set ORBIT_SECRET_KEY to a persistent random value.
docker compose up --build -d
```

Open <http://localhost:8000>. The `orbit-data` volume persists the SQLite database. The example defaults to HTTP-friendly cookies for local testing. Before production, set `ORBIT_ENV=production`, replace `ORBIT_SECRET_KEY` with a long random secret, set `ORBIT_COOKIE_SECURE=1`, and put the service behind HTTPS.

## Configure AI

In **Settings → AI provider**, set:

- Base URL, for example `https://api.openai.com/v1`
- A model identifier supported by your provider
- Your API key

The provider must implement the OpenAI-compatible `POST /chat/completions` contract. ORBIT sends credentials only from the server and encrypts saved keys at rest using a key derived from `ORBIT_SECRET_KEY`. AI provider costs are paid to the provider by the account owner. The app deliberately does not contain a bundled API key.

A server-wide provider can alternatively be configured with `OPENAI_API_KEY`, `OPENAI_BASE_URL` and `OPENAI_MODEL`.

## Configure GitHub

In **Settings → GitHub**, save a fine-grained personal access token scoped to the repositories ORBIT should access. Grant repository metadata read access and Contents read/write access for file commits. Tokens are encrypted at rest and never returned to the browser. Use least privilege and revoke the token in GitHub if it is exposed.

## Data and security notes

- SQLite is stored at `ORBIT_DATABASE` (default `data/orbit.sqlite3`). Back it up regularly.
- Keep `ORBIT_SECRET_KEY` stable and private. Changing it invalidates sessions and makes previously encrypted integration credentials unreadable.
- Use HTTPS in production. Do not expose the development server directly to the public internet.
- Passwords are hashed with Werkzeug's scrypt implementation; sessions are signed and HttpOnly; state-changing API routes require a CSRF token.
- API keys are encrypted at rest. Application logs do not print API keys.
- Basic in-process rate limits are included. For multiple application workers or public production deployments, add a shared rate limiter and monitoring at the reverse proxy.
- Workspace invitation codes are bearer secrets: share them privately. Anyone holding a code can join that workspace.
- The first release does not include email verification, password reset, scheduled/background automations, real-time co-editing, billing, or mobile-native packages. Those require additional infrastructure and should not be represented as present features.

## Tests

```bash
python -m unittest discover -s tests -v
```

The tests exercise authentication, CSRF enforcement, workspace isolation, project/task/note persistence, search and health checks. AI and GitHub external calls require real provider credentials and are not faked by the test suite.

## API overview

All authenticated endpoints use the session cookie. For `POST`, `PUT`, `PATCH` and `DELETE`, send the `X-CSRF-Token` returned by `GET /api/me`.

- `GET /api/health`, `GET /api/me`, `GET /api/dashboard`
- `GET|POST /api/projects`, `PATCH|DELETE /api/projects/{id}`
- `GET|POST /api/projects/{id}/tasks`, `PATCH /api/tasks/{id}`
- `GET|POST /api/notes`, `DELETE /api/notes/{id}`, `GET /api/search?q=...`
- `GET|POST /api/conversations`, `GET /api/conversations/{id}`, `POST /api/chat`
- `POST /api/studio/generate`
- `GET|POST /api/workflows`, `POST /api/workflows/{id}/run`, `GET /api/workflows/{id}/runs`
- `GET|POST /api/workspaces`, `POST /api/workspaces/join`
- `GET /api/settings`, `PUT /api/settings/ai`, `PUT /api/settings/github`
- `GET /api/github/repos`, `POST /api/github/file`

## License

MIT. See [LICENSE](LICENSE).

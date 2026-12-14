# .NET Core 8 Authoritative API & AI Orchestrator (ADR-002, ADR-011, ADR-012)

This directory contains the ASP.NET Core 8 authoritative API boundary matching
`docs/architecture/solution-architecture.md`, `docs/architecture/ADR-011-persistence-separation.md`,
and `docs/architecture/ADR-012-local-ai-runtime.md`.

## Architecture Alignment

- **Authoritative System of Record (ADR-011 — SQL Server)**: Uses `Microsoft.EntityFrameworkCore.SqlServer` / `Microsoft.Data.SqlClient` (T-SQL parameterized queries, zero PostgreSQL/Npgsql/pgvector dependencies). Configured via `SQLSERVER_CONNECTION_STRING` or `SQL_HOST` / `SQL_DB_NAME` / `SQL_USER` / `SQL_PASSWORD`.
- **Physically Separate Vector Store (ADR-011)**: Never stores or queries embeddings inside SQL Server. `LlmRuntimeService.SearchAuthorizedVectorsAsync` sends SQL Server-authorized document IDs to the private Python FastAPI service (`/api/v1/tools/vectors/search`) backed by a separate SQLite + `sqlite-vec` database, then revalidates every returned citation.
- **Authorization First (ADR-009 / SEC-004)**: `AuthorizationPolicyEngine` enforces `Personal`, `Project`, `Department`, `Organization`, and `System` scopes before vector retrieval or mutations. `SystemAdmin` does not implicitly gain read access to confidential project documents.
- **Local-First AI Runtime (ADR-012)**: `LlmRuntimeService` defaults to local **Ollama** (`qwen3.5:4b` generation, `qwen3-embedding:0.6b` 1024-dimensional embeddings) with strict dimension validation and zero required cloud API keys.
- **Private Versioned Python Service Contract (ADR-004 / ARC-012-03 / SEC-012-01)**: Communicates with `src/ai/app.py` exclusively over HTTP (`/api/v1/tools/*`) with mandatory fail-closed `X-Internal-Service-Token`.

## Local Authentication

The .NET API now owns the local application session. Its React client uses the
cookie endpoints below; the Google/Firebase and Express/PostgreSQL code remains
an isolated preview and is not the authentication path for this application.

| Method and route | Behavior |
| --- | --- |
| `GET /api/auth/csrf` | Issues an antiforgery cookie and request token. |
| `POST /api/auth/local/login` | Verifies the SQL Server account/password and issues an HttpOnly cookie. |
| `GET /api/auth/me` | Returns the current SQL-resolved user and single effective role. |
| `POST /api/auth/logout` | Expires the cookie and writes an authentication audit event. |
| `POST /api/auth/windows/login` | Optional IIS boundary; disabled unless `AUTH_WINDOWS_ENABLED=true` and a trusted authenticated `WindowsIdentity` is present. |

Unsafe controller requests require the `RequestVerificationToken` header. Local
login has both a per-IP limit (10 attempts/minute) and SQL-backed lockout (five
failed password attempts for 15 minutes). Authentication audit writes are in
the same SQL transaction as the corresponding login outcome; audit failures
fail the request closed. Cookie tickets are revalidated against SQL Server on
each authenticated request, so disabling an account or changing its role
invalidates the next request. The current policy engine accepts one recognized
role per account; absent, unknown, or multiple assignments fail closed.
Unhandled API exceptions are logged server-side and returned as generic Problem
Details; stack traces and request headers are not sent to the client.

The migration `Database/Migrations/001_authentication.sql` creates the user,
role, user-role, external-identity, authentication-audit, and schema-version
tables. It seeds only role names already used by the current policy/UI model.
Permissions are enforced by the existing `AuthorizationPolicyEngine`; there is
no approved SQL permission matrix or separate permission table yet. Department
and organization attributes remain unset until provisioned from an approved
source. `SystemAdmin` does not bypass project-content policy.

### Windows local setup

Run PowerShell from the repository root. This targets the locally verified
Windows-integrated SQL Server and uses a development-only self-signed
certificate trust setting if required:

```powershell
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:SQL_HOST = 'localhost'
$env:SQL_DB_NAME = 'ITProjectCopilot'
$env:SQL_TRUST_SERVER_CERTIFICATE = 'true'
sqlcmd -S localhost -d ITProjectCopilot -E -C -b -i .\src\dotnet-api\Database\Migrations\001_authentication.sql
```

Provision the first administrator from an interactive terminal. The password
is masked, confirmed, must be 12-256 characters, and is stored only as an ASP.NET
Core Identity `PasswordHasher<TUser>` hash. The command creates a new account
with `SystemAdmin`; if the username already exists it makes no changes and does
not add or elevate any role.

```powershell
dotnet run --project .\src\dotnet-api\ProjectIntelligence.Api.csproj -- --bootstrap-admin
```

Start the API and existing React/Vite shell in separate terminals:

```powershell
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:SQL_HOST = 'localhost'
$env:SQL_DB_NAME = 'ITProjectCopilot'
$env:SQL_TRUST_SERVER_CERTIFICATE = 'true'
dotnet run --project .\src\dotnet-api\ProjectIntelligence.Api.csproj -- --urls http://localhost:5000
```

```powershell
npm run dev
```

The frontend is at `http://localhost:3000`; the .NET API is at
`http://localhost:5000`. Override the API URL with `VITE_DOTNET_API_URL` and
the allowed browser origin with `CORS_ALLOWED_ORIGINS` (semicolon-delimited).
The development cookie omits `Secure` only when the request itself is HTTP;
non-development cookies always require HTTPS. Deploy behind HTTPS and configure
only trusted origins/proxies.

For IIS Windows Authentication, enable Windows Authentication in IIS and
configure the ASP.NET Core hosting integration to supply the authenticated
Windows principal. Then set `AUTH_WINDOWS_ENABLED=true` and explicitly insert
the approved `Windows` external-identity-to-user mapping in SQL Server. The API
accepts only an authenticated `WindowsIdentity`; it does not read identity
headers. No Windows login button is shown. This boundary has not been validated
in the organization IIS/domain environment.

### Project actions worklist

The operational actions worklist uses the additive, idempotent migration
`Database/Migrations/002_project_actions.sql`. It creates SQL Server
`projects`, `project_members`, `project_member_history`, `actions`, and
`action_history` tables when they are absent. Review the script and confirm the
target database before applying it:

```powershell
sqlcmd -S localhost -d ITProjectCopilot -E -C -b -i .\src\dotnet-api\Database\Migrations\002_project_actions.sql
```

Do not rerun authentication migration `001` to install this module. Migration
`002` is idempotent and records schema version 2. Manual actions, membership,
assignments, status changes, human review decisions and follow-up notes are
stored in SQL Server. AI proposals remain unassigned and `PendingApproval`
until an authorized project manager approves them. The React Actions Worklist
uses `/api/v1/action-projects` and `/api/v1/actions`; it does not change the
existing login endpoints or project-proposal approval flow.

Run the API boundary and filter unit tests with:

```powershell
dotnet test .\tests\dotnet-api.Tests\ProjectIntelligence.Api.Tests.csproj
```

The existing project/folder/reporting prototype routes outside this worklist
may still not be implemented by the .NET API; only the routes described in the
API contract are claimed operational.

After local sign-in, the React shell opens the operational Actions Worklist.
Legacy Project Workspace mutations and Folder Management operations remain
visible for continuity but are disabled with an availability notice. Folder
Management no longer sends automatic requests while opening; these screens
must not be treated as operational until their .NET API routes are implemented.

## Running Locally (requires .NET 8 SDK + SQL Server + Ollama)

```bash
# Terminal 1: Private Python AI, Hybrid OCR & separate SQLite+sqlite-vec vector service
# Copy .env.example to .env (sets REQUIRE_SQLITE_VEC=true by default) or export directly:
export PYTHON_SERVICE_TOKEN="replace-with-strong-secret"
export REQUIRE_SQLITE_VEC="true"
pip install -r src/ai/requirements.txt
uvicorn app:app --app-dir src/ai --env-file .env --host 127.0.0.1 --port 8001

# Terminal 2: Authoritative .NET Core 8 API
export PYTHON_SERVICE_URL="http://127.0.0.1:8001"
export PYTHON_SERVICE_TOKEN="replace-with-strong-secret"
export OLLAMA_BASE_URL="http://127.0.0.1:11434"
dotnet build src/dotnet-api/ProjectIntelligence.Api.csproj
dotnet run --project src/dotnet-api/ProjectIntelligence.Api.csproj
```

> **AI Studio Cloud Preview Isolation Note**: The AI Studio browser preview container provides Node.js 22 and Python 3.11 without `.NET` SDK, SQL Server, or Ollama. Root `server.ts` is strictly an isolated preview adapter for the React UI and is NOT the authoritative production API.

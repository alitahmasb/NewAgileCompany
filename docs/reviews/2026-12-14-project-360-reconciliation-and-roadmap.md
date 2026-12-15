# گزارش تطبیق جامع، ماتریس نیازمندی به کد و برنامه اجرایی Project 360

- **تاریخ:** 2026-12-14 (۱۴ دسامبر ۲۰۲۶)
- **مبنای تطبیق:**
  - سند جامع محصول: `public/assets/aistudio/Project360_Comprehensive_Specification_FA_79a1f6ed.md` (نسخه 0.9)
  - تصمیم مالک محصول (2026-12-14): ادامه روی Repository فعلی، فناوری‌های مصوب، سیاست حفظ شماره ADRها و اولویت ۱۱ مرحله‌ای
  - کد واقعی و کل مستندات `docs/` در وضعیت فعلی Workspace
- **قواعد برچسب‌گذاری:**
  - `APPROVED`: تصمیم صریح مالک محصول (الزام‌آور)
  - `OBSERVED`: واقعیت تأییدشده در کد منبع، Migrationها یا خروجی اجرای تست‌ها
  - `CONFLICT`: تعارض بین دو سند، بین سند و کد، یا بین Git و دیتابیس
  - `UNKNOWN`: اطلاعات موجود نیست (حدس زده نمی‌شود؛ قبل از پیاده‌سازی وابسته باید تعیین شود)
  - `PROPOSED`: طرح پیشنهادی نیازمند تأیید مالک محصول

---

## ۱. ساختار کامل Repository و وضعیت پوشه `docs/` (`OBSERVED`)

### ۱.۱ ساختار کدبیس فعلی

| مسیر | نقش واقعی (`OBSERVED`) | وضعیت نسبت به معماری هدف (`APPROVED`) |
| --- | --- | --- |
| `src/dotnet-api/` | **Backend اصلی هدف (`.NET 8 / ASP.NET Core`)** متصل به SQL Server (`Microsoft.Data.SqlClient`). شامل Auth کوکی + CSRF + Lockout + Audit، اسلایس عملیاتی `ActionProjectsController` و `ActionsController`، `ManagementReportingController`، `ProjectsController`، `LlmRuntimeService` و Migrationهای `001` و `002`. | **هم‌راستا (پایه اصلی)** — فاقد Folder Mapping، Document Intake، Durable Queue و `BackgroundService`. |
| `src/ai/` | **سرویس پردازش AI و OCR با Python + FastAPI**: `app.py` (Fail-Closed `X-Internal-Service-Token`)، `providers.py` (Ollama `qwen3.5:4b` و `qwen3-embedding:0.6b` با 1024 بُعد)، `vector_store.py` (`SqliteVecVectorStore` با `vec0` و پارتیشن ACL)، `ocr/pdf_ocr_hybrid.py` (v5.4.0)، `llm_tools.py` (هیوریستیک/Regex). | **هم‌راستا با نیاز به تکمیل** — `_INGESTION_JOBS` در `app.py` صرفاً In-Memory است و `llm_tools.py` هنوز LLM-backed نیست. |
| `src/App.tsx`, `src/components/*`, `src/i18n/LocaleContext.tsx`, `src/lib/api.ts` | **Frontend هدف**: React 19.3 + Vite 8 + TypeScript 5.9 + Tailwind CSS v4، دوزبانه با پیش‌فرض فارسی (RTL) و انگلیسی (LTR). | **هم‌راستا با شکاف اتصال** — `ActionWorklist`, `ManagementDashboard`, `InstantProjectReport` به `.NET` وصل‌اند؛ `AdminFoldersView` و بخش‌هایی از `ProjectWorkspace` به مسیرهای پیاده‌سازی‌نشده در `.NET` اشاره می‌کنند. ۲ خطای TypeScript در `AdminFoldersView.tsx` (خطوط ۴۹۲ و ۴۹۴) مشاهده شد. |
| `tests/` | تست‌های واحد `.NET` (`tests/dotnet-api.Tests/` — ۱۱ تست xUnit)، تست‌های TS (`tests/policy.test.ts` + `tests/apiErrors.test.ts` — ۱۱ تست)، تست‌های Python (`tests/test_conformance.py` — ۲۶ تست) و بنچمارک (`tests/benchmark_vector_store.py`). | **هم‌راستا با نیاز به تست‌های Integration/E2E** روی SQL Server، Worker، Queue و Ollama. |
| `server.ts`, `src/db/*`, `src/middleware/auth.ts`, `src/lib/firebase*.ts`, `src/server/gemini.ts`, `firebase-applet-config.json` | **لایه Legacy AI Studio Cloud Preview Prototype** (Express 5 + Drizzle + PostgreSQL/pgvector 768d + Firebase Auth + `@google/genai`). | **ایزوله و خارج از Runtime اصلی (`ADR-017`)** — بدون تحلیل وابستگی و تأیید مالک محصول حذف نمی‌شود. |
| `/TEst` | فایل تستی ۲ خطی با محتوای `11` در ریشه پروژه. | **فایل اضافه (`OBSERVED`)** — بدون تأیید حذف نشده؛ پیشنهاد پاکسازی در PR مستقل. |

### ۱.۲ یافته‌های بررسی پوشه `docs/` (`OBSERVED` / `CONFLICT`)

تمام ۱۴ فایل پیشین پوشه `docs/` بازبینی شدند. موارد ناسازگار/کهنه زیر شناسایی و در همین مرحله اصلاح شدند:
1. **`CONFLICT` شماره‌گذاری ADRها**: سند جامع v0.9 (بخش ۲۴) شماره‌گذاری متفاوتی (`ADR-001`..`ADR-015`) داشت. طبق تصمیم مالک محصول، شماره‌های `ADR-001`..`ADR-012` حفظ شدند، `ADR-013` تا `ADR-017` ایجاد شدند و جدول نگاشت کامل در [ADR-INDEX.md](../architecture/ADR-INDEX.md) ثبت شد.
2. **`CONFLICT` استراتژی Repository**: سند جامع v0.9 (بخش ۱۷ و ۲۱) ساخت Repo جدید (`ITProjectCopilot`) را پیشنهاد کرده بود که طبق تصمیم 2026-12-14 مالک محصول منتفی شد و در [ADR-017](../architecture/ADR-017-prototype-isolation-and-incremental-evolution.md) ثبت گردید.
3. **مستندات کهنه (Stale) در `docs/`**:
   - `docs/product/bilingual-ui-requirements.md` هنوز ادعا می‌کرد `index.html` دارای `lang="en"` است و UI دوزبانه نیست (در حالی که `index.html` دارای `lang="fa" dir="rtl"` و `LocaleContext.tsx` پیاده‌سازی شده است) ← اصلاح شد.
   - `docs/testing/test-strategy.md` هنوز ادعا می‌کرد ریپازیتوری هیچ کد یا تست ندارد ← اصلاح شد.
   - `docs/development/setup-and-workflows.md` هنوز به `backend/server.ts` (Bun preview حذف‌شده) و دستورات `bun run` اشاره می‌کرد ← اصلاح شد.

---

## ۲. ماتریس Requirement-to-Code (تطبیق نیازمندی با کد و تست)

### ۲.۱ نیازمندی‌های عملکردی (`FR-001` تا `FR-016` و دامنه‌های تکمیلی)

| شناسه | قابلیت | برچسب وضعیت | فایل‌های مرتبط (کد واقعی) | تست‌های موجود | شکاف‌ها و اقدامات لازم |
| --- | --- | --- | --- | --- | --- |
| **FR-001** | مدیریت پروژه | `OBSERVED` (جزئی) | `src/dotnet-api/Controllers/ActionProjectsController.cs`, `ProjectsController.cs`, `Services/ActionManagementService.cs`, `Database/Migrations/002_project_actions.sql`, `src/components/ActionWorklist.tsx` | `tests/dotnet-api.Tests/*` (تست‌های Policy/Contract؛ بدون تست Integration SQL) | ویرایش پروژه (`PUT/PATCH`) و چرخه وضعیت رسمی (`OPEN-014`) در `.NET` ناقص است؛ دو مسیر موازی `/api/v1/projects` (با `PendingApproval`) و `/api/v1/action-projects` (مستقیماً `Approved`) وجود دارد که باید یکپارچه/شفاف شوند. |
| **FR-002** | عضویت پروژه با تاریخچه | `OBSERVED` (پیاده‌سازی‌شده در `.NET`) | `ActionProjectsController.cs` (`ListMembers`, `ListEligibleUsers`, `AddMember`, `DeactivateMember`), `ActionManagementService.cs`, `002_project_actions.sql` (`project_members`, `project_member_history`) | `tests/dotnet-api.Tests/ProjectActionAccessPolicyTests.cs` | ریسک `DBR-002`: ستون `project_members.role_code` کلید خارجی به `AppRoles` ندارد؛ تست Integration زنده SQL Server نیاز است. |
| **FR-003** | Folder Mapping (چندکاربره و چندپروژه‌ای) | `CONFLICT` / `MISSING` در `.NET` | **در `.NET`: وجود ندارد.** فقط در Prototype (`server.ts`: `/api/v1/admin/folder-roots`, `src/db/schema.ts`: `userFolderRoots`, `projectFolderMappings`) و UI (`src/components/AdminFoldersView.tsx`). | `tests/policy.test.ts` (`validateLocalPath` و ایزولاسیون مالکیت) | **اولویت ۱**: ایجاد Migration جدید در SQL Server برای `user_project_folder_mappings`، پیاده‌سازی Controller/Service در `.NET`، و اتصال `AdminFoldersView.tsx` به `.NET`. |
| **FR-004** | دریافت سند (Upload توسط Agent/کاربر) | `MISSING` در `.NET` | **در `.NET`: وجود ندارد.** فقط در Prototype (`server.ts:790` به‌صورت متن JSON در PostgreSQL). | وجود ندارد در `.NET` | **اولویت ۲ تا ۴**: ایجاد Multipart Upload API در `.NET` با بررسی عضویت پروژه، اعتبارسنجی فایل (پسوند/MIME/حجم/محتوا)، ذخیره امن در Windows Local FS (`ADR-013`) و محاسبه SHA-256 و Byte Size در سرور. |
| **FR-005** | پاسخ غیرهم‌زمان `202 Accepted` | `MISSING` | وجود ندارد در `.NET`. (`src/ai/app.py:209` یک `create_ocr_job` صرفاً In-Memory دارد). | وجود ندارد | **اولویت ۵**: ثبت اتمیک فایل + Metadata + Durable Job در SQL Server و بازگرداندن فوری `202 Accepted` با `jobId`, `statusUrl`, `correlationId`. |
| **FR-006** | صف پایدار اسناد در SQL Server + `.NET BackgroundService` | `MISSING` | وجود ندارد (`001` و `002` جدول Queue ندارند؛ هیچ `BackgroundService` در `src/dotnet-api/` ثبت نشده). | وجود ندارد | **اولویت ۶**: ایجاد جدول `document_processing_jobs` در SQL Server و سرویس `.NET BackgroundService` با Claim اتمیک. |
| **FR-007** | ترتیب پردازش FIFO، یک Worker، یک سند در لحظه | `MISSING` | وجود ندارد. | وجود ندارد | **اولویت ۶ و ۷**: پیکربندی یک Worker، برداشت FIFO (`ORDER BY created_at_utc, id`)، Crash Recovery برای Jobهای مانده در `Processing`، Retry/Backoff و Poison Job (`OPEN-010`). |
| **FR-008** | نسخه سند، SHA-256، Byte Size و Metadata استخراج | `CONFLICT` / `UNKNOWN` | جداول `documents` و `document_versions` در دیتابیس زنده مالک محصول مشاهده شده‌اند (بخش ۱۰ سند)، ولی **Migration 003 در Git موجود نیست**. در Python: `pdf_ocr_hybrid.py` SHA-256 خام فایل را محاسبه می‌کند. | `tests/test_conformance.py::test_raw_file_sha256` | همگام‌سازی فوری Migration 003 از SQL Server واقعی؛ رفع `DBR-001` (تطابق `project_id` بین `documents` و `document_versions`)؛ اصلاح `src/ai/llm_tools.py` که هنوز متن استخراج‌شده را Hash می‌کند. |
| **FR-009** | Chunking / Indexing و مرزبندی متن Chunk | `OBSERVED` (در Python) / `PARTIAL` | `src/ai/vector_store.py` (`SqliteVecVectorStore`), `src/ai/app.py` (`/api/v1/tools/vectors/upsert`), `src/ai/llm_tools.py` (`hash_and_chunk`). جدول `document_chunks` در SQL Server زنده هست ولی در Migration ریپو نیست. | `tests/test_conformance.py` (۱۵ تست `vec0` که در این محیط به‌دلیل نبود `sqlite_vec` اجرا نشدند + تست‌های Dimension/ACL) | اتصال `Document BackgroundService` در `.NET` به Python OCR/Chunk/Embed/Upsert، ثبت وضعیت در `document_chunks.index_status` و تست یکپارچگی دوپایگاهی (`ADR-016`). |
| **FR-010** | RAG محلی با شواهد و کنترل دسترسی | `OBSERVED` (اسکلت در `.NET` + Python) | `src/dotnet-api/Controllers/ProjectsController.cs:220` (`QueryProjectBrain`), `Services/LlmRuntimeService.cs`, `src/ai/providers.py`, `src/ai/vector_store.py`. | `tests/test_conformance.py` (تست ACL Partition در SQLite و پیش‌فرض Ollama) | **اولویت ۸**: `ProjectsController.cs:240` به `dbo.documents` کوئری می‌زند که Migrationاش در ریپو نیست؛ افزودن Audit کوئری RAG، حفاظت Prompt Injection، گزارش تعارض اسناد و تست End-to-End زنده با Ollama و SQL Server. |
| **FR-011** | Graph RAG / Knowledge Graph | `PROPOSED` / `UNKNOWN` | صرفاً هیوریستیک در `src/ai/llm_tools.py` (`build_knowledge_graph`) و Prototype UI (`src/components/KnowledgeGraphView.tsx`). | وجود ندارد | طبق سند v0.9 و `ADR-008`: **در Phase A هیچ دیتابیس گراف اضافه نشود**؛ طرح حداقلی و معیار مقایسه با Vector RAG نیازمند تأیید است (`OPEN-008`). |
| **FR-012** | استخراج و ثبت Action Candidate | `OBSERVED` (API و DB در `.NET`) / `PARTIAL` (استخراج خودکار AI) | `ActionProjectsController.cs:195` (`CreateAiProposal`), `ActionManagementService.Actions.cs`, `002_project_actions.sql` (`actions`), `src/components/ActionWorklist.tsx`. | `tests/dotnet-api.Tests/ActionStatusContractTests.cs`, `ActionFilterParserTests.cs` | مسیر ثبت دستی/API برای AI Proposal آماده است؛ اما اتصال خودکار خط استخراج سند/جلسه با Ollama به `CreateAiProposal` هنوز پیاده‌سازی نشده است. |
| **FR-013** | بازبینی انسانی Action Candidate | `OBSERVED` (پیاده‌سازی‌شده و محدود در SQL + `.NET`) | `ActionsController.cs` (`ApproveProposal`, `RejectProposal`), `ProjectActionAccessPolicy.cs` (`CanReviewAiProposal`), `002_project_actions.sql` (`CK_actions_review_gate`, `CK_actions_unapproved_unassigned`). | `tests/dotnet-api.Tests/ProjectActionAccessPolicyTests.cs`, `ActionStatusContractTests.cs` | پیاده‌سازی بسیار قوی؛ نیاز به تست Integration واقعی روی Constraintهای SQL Server و تکمیل State Machine انتقال وضعیت‌ها. |
| **FR-014** | تاریخچه Action (`action_history`) | `OBSERVED` (پیاده‌سازی‌شده در `.NET`) | `ActionsController.cs` (`AddFollowUp`, `GetHistory`), `ActionManagementService.Actions.cs`, `002_project_actions.sql` (`action_history`). | تست واحد در `tests/dotnet-api.Tests/`؛ بدون تست Integration SQL | افزودن تست‌های Integration برای ثبت کامل تغییرات وضعیت/اولویت/مالک/بازبینی. |
| **FR-015** | گزارش مدیریتی ترکیبی (گزینه B: SQL + AI) | `PARTIAL` (`OBSERVED` فقط SQL هم‌زمان) | `ManagementReportingController.cs`, `ManagementReportingService.cs`, `src/components/ManagementDashboard.tsx`, `InstantProjectReport.tsx`. | `tests/dotnet-api.Tests/ManagementReportingAggregationTests.cs`, `ManagementReportingControllerTests.cs` | **اولویت ۹**: گزارش فعلی صرفاً SQL و هم‌زمان است؛ افزودن لایه تحلیل AI جدا از داده قطعی SQL و شواهد اسناد طبق `ADR-014`. |
| **FR-016** | صف و Worker مستقل گزارش | `MISSING` | وجود ندارد در `.NET` و SQL Server. | وجود ندارد | **اولویت ۹**: ایجاد جدول `report_jobs` و `ReportProcessingWorker` (`BackgroundService`) کاملاً جدا از Ingestion (`ADR-014`). |
| **SEC-11** | حوزه قراردادها، شرکت‌ها و ادارات | `MISSING` در `.NET` و SQL Server | فقط مدل ساده در Prototype (`src/db/schema.ts:contracts`, `server.ts:580`). جداول `Companies`, `Departments`, `ContractDepartments`, `Amendments`, `Guarantees`, `Payments`, `Parties`, `Attachments` در SQL Server وجود ندارند. | وجود ندارد | **اولویت ۱۰**: طراحی Migration نرمال‌شده با `decimal(p,s)` + واحد پول پس از حل `OPEN-021` و `OPEN-022`. |
| **SEC-13** | Desktop Agent | `MISSING` | وجود ندارد. فقط UI مرورگری متادیتا (`AdminFoldersView.tsx` — Browser-Assisted Folder Discovery). | وجود ندارد | **اولویت ۱۱**: پس از تعیین `OPEN-003` (فناوری، نصب، FileSystemWatcher/Polling، رفتار Delete/Rename، Offline Queue). |
| **UI-FA** | رابط کاربری دوزبانه فارسی (RTL پیش‌فرض) / انگلیسی (LTR) | `OBSERVED` (پیاده‌سازی‌شده با ۲ خطای TS) | `index.html` (`lang="fa" dir="rtl"`), `src/i18n/LocaleContext.tsx`, `src/index.css`, `src/App.tsx`, تمام `src/components/*.tsx`. | تست بصری/خودکار RTL/LTR هنوز وجود ندارد. | رفع ۲ خطای TypeScript در `AdminFoldersView.tsx:492,494`؛ افزودن تست‌های رگرسیون دوزبانه و بررسی کلیدهای ترجمه برای صفحات جدید. |

### ۲.۲ نیازمندی‌های غیرعملکردی (`NFR-001` تا `NFR-010`)

| شناسه | موضوع | وضعیت (`OBSERVED`) | شکاف کلیدی |
| --- | --- | --- | --- |
| **NFR-001** | اتمیک بودن ثبت فایل و Job / جبران خطا | `MISSING` | با پیاده‌سازی Document Intake (`ADR-013`) ایجاد و تست شود. |
| **NFR-002** | پایداری صف‌های سند و گزارش در SQL Server | `MISSING` | فعلاً صف OCR در `src/ai/app.py` فقط در RAM است (`_INGESTION_JOBS`). |
| **NFR-003** | امنیت فایل (مسیر سرور، ضد Path Traversal، ضد Overwrite) | `PARTIAL` | `validateLocalPath` در TS تست شده؛ پیاده‌سازی Canonical Root Path در `.NET` هنوز انجام نشده. |
| **NFR-004** | محاسبه SHA-256 و Byte Size سمت سرور | `PARTIAL` | در `pdf_ocr_hybrid.py` موجود است؛ در `.NET` Intake API هنوز ایجاد نشده. |
| **NFR-005** | ایزولاسیون پروژه و عدم نشت Cross-Project | `OBSERVED` (در Auth/Actions/Reporting/VectorStore) | در `ActionProjects`, `Actions`, `ManagementReporting` و `SqliteVecVectorStore` اعمال شده؛ باید روی Document Intake، Folder Mapping و Report Jobs نیز enforce و تست شود. |
| **NFR-006** | ممیزی عملیات حساس با Actor و UTC | `OBSERVED` (در Auth و ActionHistory) / `PARTIAL` | `AppAuthenticationAudit`, `project_member_history`, `action_history` موجودند؛ جدول ممیزی جامع برای Document/RAG/Report/Folder Mapping باید اضافه شود. |
| **NFR-007** | بازیابی و Retry کنترل‌شده (بدون Retry بی‌نهایت) | `MISSING` | وابسته به تعیین سیاست `OPEN-010` و پیاده‌سازی Worker (`ADR-013`). |
| **NFR-008** | مشاهده‌پذیری (`CorrelationId` و `JobId`) | `PARTIAL` | `AppAuthenticationAudit` دارای `CorrelationId` و `ChatAnswerResponse` دارای `traceId` است؛ انتشار سرتاسری `X-Correlation-Id` از `.NET` به Queue، Worker و Python هنوز پیاده‌سازی نشده. |
| **NFR-009** | حریم داده و اجرای محلی AI | `OBSERVED` (در `.NET` و Python) | پیش‌فرض `.NET` و Python کاملاً محلی (Ollama) است؛ `@google/genai` فقط در Prototype ایزوله (`server.ts`) باقی مانده. |
| **NFR-010** | سادگی و پرهیز از Overengineering | `APPROVED` / `OBSERVED` | بدون Message Broker، بدون MinIO/S3، بدون Graph DB، تداوم روی کدبیس موجود. |

---

## ۳. تطبیق Migrationها و حل اختلاف Schema واقعی SQL Server (بخش ۴.۵ و ۴.۶)

### ۳.۱ مقایسه جداول موجود در Git با جداول مشاهده‌شده در SQL Server

| منبع | جداول | تعداد جدول | وضعیت |
| --- | --- | ---: | --- |
| **`001_authentication.sql`** (`OBSERVED` در Git) | `AppSchemaVersions`, `AppUsers`, `AppRoles`, `AppUserRoles`, `AppExternalIdentities`, `AppAuthenticationAudit` | 6 | موجود، Idempotent، نسخه `1` |
| **`002_project_actions.sql`** (`OBSERVED` در Git) | `projects`, `project_members`, `project_member_history`, `actions`, `action_history` | 5 | موجود، Idempotent، نسخه `2` |
| **جمع Migrationهای موجود در Git** | — | **11** | — |
| **دیتابیس زنده مالک محصول** (`OBSERVED` در سند v0.9 بخش ۱۰) | ۱۱ جدول بالا + **`documents`**, **`document_versions`**, **`document_chunks`** (با `AppSchemaVersions = 3` رکورد، جمع ۷۳ ردیف) | **14** | **تعارض (`CONFLICT`)**: Migration نسخه `3` روی SQL Server اجرا شده ولی فایل `003_*.sql` در Git وجود ندارد! |
| **خروجی قدیمی مکالمه قبلی** | ادعای ۲۰ جدول / ۱۶۹ ستون | **20** | **`CONFLICT` / `OPEN-001`**: هنوز با استخراج مجدد روی دیتابیس هدف تطبیق داده نشده. |

### ۳.۲ حل تعارض‌های مستند و بررسی ریسک‌های دیتابیس (`DBR-001` تا `DBR-007`)

1. **تعریف کامل `CK_actions_review_gate` (حل‌شده از `002_project_actions.sql:123-131` — `OBSERVED`)**:
   ```sql
   CONSTRAINT CK_actions_review_gate CHECK (
       (is_ai_candidate = 0 AND review_status = N'NotRequired' AND confidence IS NULL)
       OR
       (is_ai_candidate = 1 AND review_status IN (N'PendingApproval', N'Approved', N'Rejected')
           AND source_type <> N'Manual' AND confidence IS NOT NULL)
   ),
   CONSTRAINT CK_actions_unapproved_unassigned CHECK (
       review_status <> N'PendingApproval' OR assigned_to_user_id IS NULL
   )
   ```
2. **وضعیت `Migration 003` (`documents`, `document_versions`, `document_chunks`) — `CONFLICT` / `UNKNOWN`**:
   - **شواهد در کد `.NET` (`OBSERVED`)**: `src/dotnet-api/Controllers/ProjectsController.cs:235-242` به جدول `documents` با ستون‌های `id`, `project_id`, `title`, `access_scope`, `created_by_uid`, `processing_status` کوئری می‌زند.
   - **شواهد در سند v0.9 بخش ۶ و ۱۰ (`OBSERVED`)**: `document_versions` شامل `file_name`, `source_sha256`, `byte_size`, `extracted_char_count`, `extraction_engine/version`, `needs_worklist_review`, `processing_status`, `processing_error` و کلید یکتا `Unique(document_id, id)` و دو FK مستقل به `documents` و `projects` است؛ `document_chunks` شامل `document_id`, `version_id`, `chunk_index`, `content_sha256`, `char_count`, `index_status` و FK مرکب است.
   - **قاعده ایمنی (`APPROVED`)**: از آنجا که DDL دقیق `003_*.sql` در Git وجود ندارد، **ساختن یک فایل `003` حدسی ممنوع است** زیرا ممکن است با ستون‌ها/Constraintهای دیتابیس واقعی شما تعارض ایجاد کند.
   - **اقدام الزامی برای بستن قطعی اختلاف Migration 003**: اجرای اسکریپت استخراج زیر روی SQL Server واقعی و تحویل خروجی آن برای ساخت دقیق و Idempotent فایل `src/dotnet-api/Database/Migrations/003_documents_baseline.sql` پیش از نوشتن Migrationهای بعدی (`004_folder_mappings_and_queues.sql`):

```sql
-- 1) Reconcile exact table/column count & schema versions (OPEN-001 / DBR-007)
SELECT VersionNumber, AppliedAtUtc FROM dbo.AppSchemaVersions ORDER BY VersionNumber;

SELECT COUNT(DISTINCT t.object_id) AS TableCount, COUNT(*) AS ColumnCount
FROM sys.tables t JOIN sys.columns c ON c.object_id = t.object_id
WHERE t.is_ms_shipped = 0;

SELECT s.name AS SchemaName, t.name AS TableName
FROM sys.tables t JOIN sys.schemas s ON s.schema_id = t.schema_id
WHERE t.is_ms_shipped = 0 ORDER BY s.name, t.name;

-- 2) Extract exact columns, constraints, FKs and indexes for Migration 003 tables
SELECT t.name AS TableName, c.column_id, c.name AS ColumnName,
       ty.name AS DataType, c.max_length, c.precision, c.scale, c.is_nullable,
       c.is_identity, dc.name AS DefaultName, dc.definition AS DefaultDef
FROM sys.tables t
JOIN sys.columns c ON c.object_id = t.object_id
JOIN sys.types ty ON ty.user_type_id = c.user_type_id
LEFT JOIN sys.default_constraints dc ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id
WHERE t.name IN (N'documents', N'document_versions', N'document_chunks')
ORDER BY t.name, c.column_id;

SELECT OBJECT_NAME(parent_object_id) AS TableName, name AS CheckName, definition
FROM sys.check_constraints
WHERE OBJECT_NAME(parent_object_id) IN (N'documents', N'document_versions', N'document_chunks');

SELECT fk.name AS FkName, OBJECT_NAME(fk.parent_object_id) AS TableName,
       COL_NAME(fkc.parent_object_id, fkc.parent_column_id) AS ColumnName,
       OBJECT_NAME(fk.referenced_object_id) AS RefTable,
       COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS RefColumn,
       fk.delete_referential_action_desc
FROM sys.foreign_keys fk
JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
WHERE OBJECT_NAME(fk.parent_object_id) IN (N'documents', N'document_versions', N'document_chunks')
ORDER BY TableName, FkName, fkc.constraint_column_id;
```

### ۳.۳ جدول وضعیت ریسک‌های دیتابیس (`DBR-001` تا `DBR-007`)

| شناسه | وضعیت فعلی | تصمیم / راهکار |
| --- | --- | --- |
| **DBR-001** | `OBSERVED` (باز) | در `003`/`004` باید با کلید مرکب `UNIQUE(project_id, id)` روی `documents` و FK مرکب `(project_id, document_id)` روی `document_versions` تضمین شود پروژه نسخه با پروژه سند یکی است. |
| **DBR-002** | `OBSERVED` (باز) | `project_members.role_code` نقش سطح پروژه (`ProjectMember` / `ProjectManager`) است نه الزاماً همه نقش‌های سیستمی `AppRoles`. پیشنهاد (`PROPOSED`): افزودن `CHECK (role_code IN (N'ProjectMember', N'ProjectManager'))` یا جدول مرجع نقش پروژه پس از تأیید `OPEN-013`. |
| **DBR-003** | `UNKNOWN` | دامنه مجاز `classification` و اثر آن بر دسترسی نیازمند تأیید (`OPEN-015`). |
| **DBR-004** | **`APPROVED` (حل شد)** | طبق تصمیم مالک محصول و `ADR-016`: متن کامل Chunk در SQLite/`sqlite-vec` نگهداری می‌شود و `document_chunks` در SQL Server صرفاً متادیتا، هش و وضعیت ایندکس را نگه می‌دارد. |
| **DBR-005** | `OBSERVED` (باز) | جداول Durable Queue اسناد و گزارش هنوز وجود ندارند؛ در Migration `004` (اسناد/Folder Mapping) و Migration `005` (گزارش) ایجاد خواهند شد. |
| **DBR-006** | `OBSERVED` (مراقبتی) | `UNIQUE(document_id, id)` روی `document_versions` به احتمال زیاد هدف FK مرکب از `document_chunks(document_id, version_id)` است؛ **حذف نشود** و با خروجی کوئری FK بالا تأیید گردد. |
| **DBR-007** | `CONFLICT` (باز) | با اجرای کوئری شمارش جداول روی دیتابیس هدف، تعارض ۱۴ در برابر ۲۰ جدول یک‌بار برای همیشه بسته شود. |

---

## ۴. نقش، محدوده و سیاست نگهداری Prototype (`server.ts` و وابستگی‌های PostgreSQL / Firebase / Gemini) (بخش ۴.۸)

طبق [ADR-017](../architecture/ADR-017-prototype-isolation-and-incremental-evolution.md)، هیچ‌یک از فایل‌های زیر **بدون تحلیل وابستگی و تأیید مالک محصول حذف نمی‌شوند**، اما مرز استفاده آن‌ها به‌صورت قطعی محدود و ایزوله شده است:

| فایل / وابستگی | کاربرد فعلی (`OBSERVED`) | آیا در Runtime اصلی `.NET` استفاده می‌شود؟ | سیاست مصوب |
| --- | --- | --- | --- |
| `server.ts` (1962 خط) | سرور Express برای محیط Cloud Preview در AI Studio (`npm run dev` / `start`). شامل مسیرهای نمایشی پروژه، قرارداد، جلسه، کارتابل و پوشه. | **خیر** (`src/lib/api.ts` به `.NET API` در `localhost:5000` متصل است). | **فریز شده (Read-only Legacy Preview)** — هیچ قابلیت جدیدی به آن اضافه نشود. |
| `src/db/schema.ts`, `src/db/index.ts`, `src/db/users.ts`, `src/db/drizzle.config.ts` | اسکیمای Drizzle روی PostgreSQL + `pgvector` (768 بُعد) صرفاً برای `server.ts`. | **خیر**. | ایزوله بماند؛ هرگز مرجع طراحی SQL Server نیست. |
| `src/lib/firebase.ts`, `src/lib/firebase-admin.ts`, `src/middleware/auth.ts`, `firebase-applet-config.json` | احراز هویت Google/Firebase برای `previewApiRequest` در `src/lib/api.ts` و `server.ts`. | **خیر** (`.NET` از Cookie Auth + SQL Server استفاده می‌کند). | ایزوله بماند؛ ورود جدید به Runtime اصلی ممنوع. |
| `src/server/gemini.ts`, `@google/genai` | آداپتور اختیاری Gemini صرفاً در صورت تنظیم صریح `AI_PROVIDER=gemini` در پیش‌نمایش Express. | **خیر** (`.NET` و Python فقط Ollama محلی دارند). | غیرفعال در پیش‌فرض؛ حذف در زمان بازنشستگی Prototype. |
| `src/server/policy.ts`, `src/server/validation.ts`, `src/server/aiProvider.ts` | ماژول‌های کمکی TS که مستقیماً توسط **`tests/policy.test.ts` (۸ تست امنیتی فعال)** تست می‌شوند. | توسط `npm run test` استفاده می‌شوند. | **حذف نشود** تا زمانی که معادل کامل این تست‌ها روی `.NET` مستقر و تأیید شوند. |
| `src/server/pythonTools.ts`, `src/server/seed.ts` | واسط فراخوانی FastAPI و seed داده مصنوعی برای `server.ts`. | **خیر**. | ایزوله برای Preview. |

---

## ۵. معماری As-Is در برابر معماری To-Be

### ۵.۱ وضعیت As-Is (`OBSERVED`)

```text
[React 19 + Vite 8 + Tailwind v4 (FA RTL / EN LTR)]
        │  (Cookie Auth + CSRF via src/lib/api.ts)
        ▼
[ASP.NET Core / .NET 8 API — src/dotnet-api/]
   ├── Auth (Cookie, CSRF, Lockout, Audit, --bootstrap-admin)   [OPERATIONAL]
   ├── ActionProjects & Actions (CRUD, Members, AI Gate, History)[OPERATIONAL]
   ├── ManagementDashboard & InstantProjectReport (SQL Sync)     [OPERATIONAL]
   ├── Projects/Chat RAG endpoint (queries dbo.documents)        [SKELETON / NEEDS MIGRATION 003]
   ├── Folder Mapping / Document Intake (202)                    [MISSING]
   ├── Document BackgroundService + SQL Durable Queue            [MISSING]
   └── Report BackgroundService + SQL Durable Queue              [MISSING]
        │                                    │
        ▼                                    ▼ (HTTP + X-Internal-Service-Token)
[Microsoft SQL Server]              [Python FastAPI — src/ai/app.py]
   ├── 001_authentication (6 tbl)      ├── pdf_ocr_hybrid.py v5.4.0 [READY / NEEDS BENCHMARK]
   ├── 002_project_actions (5 tbl)     ├── SqliteVecVectorStore     [READY / NEEDS sqlite_vec]
   └── (Live DB has 003: 3 tbl)        ├── Ollama Providers         [READY / NEEDS LIVE TEST]
                                       └── _INGESTION_JOBS (RAM)    [IN-MEMORY — NOT DURABLE]

[Isolated Legacy Prototype: server.ts + PostgreSQL/Drizzle + Firebase + Gemini — NOT IN PROD PATH]
```

### ۵.۲ معماری To-Be مصوب (`APPROVED`)

```text
[Windows PCs (5-PC Demo)]             [Browser (React 19 / Vite 8 / FA RTL)]
  Desktop Agent (API-only)                      │  Cookie + CSRF
        │  POST Multipart                       ▼
        └──────────────────────────► [ASP.NET Core / .NET 8 Authoritative API]
                                        ├── Identity, RBAC/ABAC, Project Membership, Audit
                                        ├── Folder Mapping API (user-specific & project-specific)
                                        ├── Document Intake API:
                                        │     Validate -> Safe Path -> Windows Local FS
                                        │     -> Server SHA-256 & Size -> SQL Metadata + Job
                                        │     -> Immediate 202 Accepted (No OCR/LLM in HTTP)
                                        ├── Action Worklist & Human Approval Gate
                                        ├── RAG Query API (Auth First -> Retrieval -> Revalidate -> LLM)
                                        ├── Report API (202 Accepted -> Independent Report Queue)
                                        │
                                        ├── [Document BackgroundService] (1 Worker, FIFO, Durable Claim,
                                        │      Crash Recovery, Bounded Retry, Poison Failed)
                                        │        ├──► Windows Local File System (Immutable Source Root)
                                        │        └──► Private Python FastAPI (X-Internal-Service-Token)
                                        │               ├── Hybrid OCR (pdf_ocr_hybrid.py v5.4.0)
                                        │               ├── Chunking + Ollama qwen3-embedding:0.6b (1024d)
                                        │               └── SQLite + sqlite-vec (Chunk Text + Vectors + ACL Partition)
                                        │
                                        └── [Report BackgroundService] (Independent Queue, Isolated from Ingestion)
                                                 ├──► SQL Server (Authoritative KPIs/Actions/Projects)
                                                 └──► Python / Ollama qwen3.5:4b (Separated AI Analysis + Evidence)
                                        │
                                        ▼
                             [Microsoft SQL Server]
                               ├── Auth, Projects, Members, Actions, Contracts/Companies/Depts
                               ├── Folder Mappings, Documents, Versions, Chunk Metadata
                               ├── document_processing_jobs (Durable Queue)
                               └── report_jobs & report_artifacts (Independent Durable Queue)
```

---

## ۶. خلاصه موارد `UNKNOWN` / تصمیم‌های باز و ریسک‌ها

### ۶.۱ وضعیت ۲۴ مورد باز سند v0.9 (`OPEN-001` تا `OPEN-024`)

| وضعیت جدید | شناسه‌ها | توضیح |
| --- | --- | --- |
| **بسته‌شده (`APPROVED` در 2026-12-14)** | `OPEN-002`, `OPEN-004`, `OPEN-005`, `OPEN-006`, `OPEN-007` | Frontend (`React 19 + Vite 8 + TS + Tailwind v4`)، ارتباط Python (`HTTP داخلی + X-Internal-Service-Token`)، مدل‌ها (`qwen3.5:4b` و `qwen3-embedding:0.6b` 1024d)، محل متن Chunk (`SQLite/Vector Store` طبق `ADR-016`). |
| **مسدودکننده فوری پیش از اولویت ۱ تا ۷ (`UNKNOWN`)** | `OPEN-001`, `OPEN-009`, `OPEN-010`, `OPEN-015`, `OPEN-016` | **۱)** خروجی DDL جداول Migration 003 و شمارش واقعی جداول (`OPEN-001`/`DBR-007`). **۲)** سیاست Retry، تعداد تلاش، Backoff و Poison Job (`OPEN-010`). **۳)** سیاست فایل‌ها: حداکثر حجم، پسوندهای مجاز، تعداد فایل و رفتار PDF رمزدار/خراب (`OPEN-016`). **۴)** مقادیر مجاز `classification` و اثر آن بر دسترسی (`OPEN-015`). (`OPEN-009` با طراحی جداول Queue جدید در Migration `004`/`005` حل می‌شود). |
| **مسدودکننده پیش از اولویت ۹ تا ۱۱ (`UNKNOWN`)** | `OPEN-003`, `OPEN-011`, `OPEN-012`, `OPEN-021`, `OPEN-022` | خروجی و محل ذخیره گزارش (`OPEN-011`)، دستی/زمان‌بندی گزارش (`OPEN-012`)، دامنه قراردادها در Phase A (`OPEN-021`)، مرجع ادارات (`OPEN-022`)، جزئیات نصب/Watch/Offline Queue در Desktop Agent (`OPEN-003`). |
| **موارد عملیاتی/حاکمیتی Phase 7 و کل پروژه (`UNKNOWN`)** | `OPEN-008`, `OPEN-013`, `OPEN-014`, `OPEN-017`, `OPEN-018`, `OPEN-019`, `OPEN-020`, `OPEN-023`, `OPEN-024` | Graph RAG (`OPEN-008`)، ماتریس نهایی نقش‌ها (`OPEN-013`)، چرخه وضعیت پروژه (`OPEN-014`)، Retention (`OPEN-017`)، Backup/RPO/RTO (`OPEN-018`)، استقرار Windows IIS/Service (`OPEN-019`)، SLA عددی (`OPEN-020`)، داده نمونه غیرمحرمانه (`OPEN-023`)، دامنه مدیر سازمانی (`OPEN-024`). |

### ۶.۲ ریسک‌های کلیدی مشاهده‌شده (`OBSERVED`)

1. **خطای فعلی TypeScript (`npm run lint` Fail)**: دو خطای تایپ در `src/components/AdminFoldersView.tsx` (خطوط ۴۹۲ و ۴۹۴) هم‌اکنون مانع سبز شدن `tsc --noEmit` هستند (در گام اول پیاده‌سازی اصلاح خواهند شد).
2. **نبود `.NET SDK`, `SQL Server`, `Ollama`, `sqlite_vec` و `.git` در محیط کانتینر AI Studio**: اعتبارسنجی واقعی `.NET Build/Test`، مایگریشن‌های SQL Server، بنچمارک VRAM روی RTX 3050 8GB و `sqlite_vec` باید روی Workstation هدف ویندوزی یا CI اجرا و گزارش شود.
3. **شکاف همگام‌سازی Migration 003**: اجرای Migration جدید روی دیتابیس بدون استخراج DDL دقیق `documents`/`document_versions`/`document_chunks` می‌تواند باعث خطای Schema یا ناسازگاری FK شود.
4. **مدیریت هم‌زمان VRAM روی RTX 3050 8GB**: هنگامی که هر دو `Document BackgroundService` (Embedding) و `Report BackgroundService` (LLM 4B) فعال باشند، نیاز به تست فشار حافظه و در صورت لزوم هماهنگی بار مدل در Ollama وجود دارد.

---

## ۷. برنامه اجرایی مرحله‌ای (منطبق با ۱۱ اولویت مصوب مالک محصول)

> **پیش‌نیاز صفر (Pre-Step 0 — قبل از کدنویسی اولویت ۱):**
> دریافت خروجی کوئری DDL برای `Migration 003` (`OPEN-001`)، ثبت `003_documents_baseline.sql` در Git، و دریافت تأیید مالک محصول روی ۴ پارامتر باز (`OPEN-010`, `OPEN-015`, `OPEN-016`, و اصلاح ۲ خطای TS در `AdminFoldersView.tsx`).

| فاز / اولویت | محدوده دقیق پیاده‌سازی | Migration / قرارداد | گیت تست و پذیرش | پیش‌نیاز باز |
| --- | --- | --- | --- | --- |
| **Step 1** | **Folder Mapping** چندکاربره و چندپروژه‌ای در `.NET` + اتصال `AdminFoldersView.tsx` و رفع ۲ خطای TS | `004_folder_mappings.sql` (`user_project_folder_mappings`) + `/api/v1/folder-mappings` | تست ایزولاسیون کاربر/پروژه، چند کاربر روی یک پروژه، ضد Path Traversal، رد کاربر غیرعضو | `OPEN-001` (تطبیق 003) |
| **Step 2 + 3 + 4** | **Document Intake در `.NET API`** + ذخیره امن روی **Windows Local FS** + محاسبه **SHA-256 و Byte Size سمت سرور** + مدیریت Idempotency/Versioning و Cleanup اتمیک | تکمیل/همگام‌سازی `003_documents_baseline.sql` + `POST /api/v1/projects/{projectId}/documents/intake` | تست Path Traversal، عدم Overwrite، تطابق SHA-256 سرور، رد فایل نامعتبر/غیرمجاز، تست Orphan Cleanup | `OPEN-016`, `OPEN-015` |
| **Step 5** | ثبت **Durable Job در SQL Server** و پاسخ فوری **`202 Accepted`** (`jobId`, `statusUrl`, `correlationId`) + اندپوینت مشاهده وضعیت Job | `005_document_processing_queue.sql` (`document_processing_jobs`) + `GET /api/v1/document-jobs/{jobId}` | اثبات عدم اجرای OCR/LLM در مسیر HTTP، ثبت اتمیک فایل+Job، بازگشت `202` | Step 2–4 |
| **Step 6 + 7** | **`DocumentProcessingWorker` (`.NET BackgroundService`)**: Claim اتمیک، **FIFO**، یک Worker / یک سند در لحظه، اتصال به Python OCR + Chunking + Ollama Embedding + `SqliteVecVectorStore` + **Retry/Backoff/Crash Recovery/Poison `Failed`** | به‌روزرسانی `document_versions` و `document_chunks.index_status` + Correlation ID | تست پردازش یک سند در لحظه، تست Kill/Restart وسط `Processing` و بازیابی، تست عدم قفل شدن صف روی فایل خراب، تست یکپارچگی SQL Server ↔ SQLite (`ADR-016`) | `OPEN-010` |
| **Step 8** | **تکمیل RAG و کنترل دسترسی** روی اسناد واقعی ایندکس‌شده: Authorization-First، Revalidation، حفاظت Prompt Injection، گزارش کمبود شواهد و تعارض نسخه‌ها، Audit | تکمیل `ProjectsController.QueryProjectBrain` + `LlmRuntimeService` + جدول/ثبت Audit | تست منفی Cross-Project، تست ابطال عضویت (Revocation)، تست Prompt Injection، بنچمارک کیفیت و VRAM روی RTX 3050 | Step 6–7 |
| **Step 9** | **Report Queue و `ReportProcessingWorker` مستقل** + مدل گزارش ترکیبی **گزینه B** (تفکیک صریح داده واقعی SQL از تحلیل AI و شواهد) | `006_report_jobs.sql` (`report_jobs`, `report_artifacts`) + `POST/GET /api/v1/reports/*` | اثبات مسدود نشدن گزارش توسط صف شلوغ اسناد (و بالعکس)، تفکیک ساختاری SQL و AI در خروجی، تست دسترسی | `OPEN-011`, `OPEN-012` |
| **Step 10** | **ماژول کامل قراردادها، شرکت‌ها و ادارات**: `Companies`, `Departments`, `Contracts`, `ContractDepartments`, `ContractAmendments`, `ContractGuarantees`, `ContractPayments`, `ContractParties`, `ContractAttachments` | `007_contracts_and_organization.sql` (مبالغ `decimal(18,2)` + `currency_code`) + API و UI | تست CRUD، روابط N:M قرارداد-اداره، یک شرکت با چند قرارداد، جداسازی پروژه‌های Type A و Type B | `OPEN-021`, `OPEN-022` |
| **Step 11** | **Desktop Agent** (API-only روی شبکه ۵ رایانه تستی) + **تست‌های End-to-End، Backup/Restore و Runbook** | قرارداد OpenAPI نهایی + پروژه `src/agent/` | جریان کامل Folder Mapping → Agent Upload → 202 → FIFO Worker → RAG → Action Review → Hybrid Report روی ۵ PC + تست Backup/Restore | `OPEN-003`, `OPEN-018`, `OPEN-019` |

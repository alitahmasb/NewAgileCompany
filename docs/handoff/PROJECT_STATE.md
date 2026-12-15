# Project 360 — Implementation State Snapshot

> وضعیت ثبت‌شده بر اساس بررسی مخزن در 2026-12-15؛ قبل از هر تصمیم اجرایی، وضعیت فعلی branch و کد را دوباره بررسی کنید.

## 1. ارزیابی کلی

**وضعیت:** Prototype قابل اجرا با شکاف‌های مهم معماری؛ محصول آماده بهره‌برداری نیست.

مرحله صفر عمدتاً صرف تطبیق مستندات، تصمیمات و roadmap شده است. این مرحله قابلیت عملیاتی جدیدی اضافه نکرده، کد یا dependency حذف نکرده است.

آخرین snapshot بررسی‌شده:
- Repository: `alitahmasb/NewAgileCompany`
- Default branch: `main`
- Commit: `078e2cc6257b9f765a1f8d6941be92bcd55d0637`
- Commit message: `docs: update architecture documentation and project status for Project 360`
- Commit timestamp: `2026-12-15T07:03:02Z`

این snapshot یک نقطه مرجع تاریخی است؛ الزاماً HEAD فعلی نیست.

## 2. وضعیت لایه‌ها

### .NET / Backend

**موجود طبق snapshot**
- SQL-backed cookie authentication
- CSRF protection و lockout
- Audit و bootstrap admin
- Project/Action slice
- Project membership/history
- AI proposal review gate و action history
- Management Dashboard
- Instant Project Report هم‌زمان و SQL-only
- RAG skeleton

**مفقود یا ناقص**
- Folder Mapping API/schema
- Document Intake کامل
- Durable document queue
- Document BackgroundService
- Report queue/worker مستقل
- جریان end-to-end از .NET به Python برای OCR/chunk/embed/vector

### Python / AI

**موجود طبق snapshot**
- FastAPI داخلی با `X-Internal-Service-Token` و fail-closed behavior
- Ollama providers
- `SqliteVecVectorStore`
- OCR implementation با فایل `pdf_ocr_hybrid.py` نسخه 5.4.0
- Conformance tests

**ناقص/ریسک**
- `_INGESTION_JOBS` در حافظه است و نباید source of truth یا صف durable تلقی شود.
- بخشی از `llm_tools.py` مبتنی بر heuristic/Regex است.
- integration انتها‌به‌انتها کامل نیست.

### Frontend

**موجود طبق snapshot**
- React 19.3، Vite 8، TypeScript 5.9، Tailwind v4
- فارسی RTL به‌صورت پیش‌فرض و انگلیسی LTR
- LocaleContext
- ActionWorklist، ManagementDashboard و InstantProjectReport به .NET متصل‌اند.

**ناقص**
- `AdminFoldersView` و بخشی از `ProjectWorkspace` هنوز به endpointهای Legacy یا پیاده‌سازی‌نشده اشاره می‌کنند.
- دو خطای TypeScript در `src/components/AdminFoldersView.tsx` گزارش شده است.
- `vite build` موفق گزارش شده، اما `tsc --noEmit` با دو خطا مواجه است.

## 3. وضعیت پایگاه داده

- Migration 001: احراز هویت، شامل ۶ جدول طبق گزارش قبلی.
- Migration 002: پروژه‌ها و اقدامات، شامل ۵ جدول طبق گزارش قبلی.
- دیتابیس زنده reportedly دارای `documents`، `document_versions` و `document_chunks` است.
- Migration 003 در Git با DDL واقعی SQL Server همگام/تأیید نشده است.
- اختلاف شمارش جدول‌ها (۱۴ در برابر ۲۰) گزارش شده و باید با queryهای metadata روی دیتابیس زنده حل شود.

**ممنوعیت عملیاتی:** قبل از بررسی DDL زنده، Migration 003 را اجرا، بازنویسی یا بر اساس حدس جایگزین نکن. ابتدا schema واقعی، indexها، FKها، constraintها و وضعیت migration history استخراج و مقایسه شود.

## 4. تست و کیفیت

| حوزه | وضعیت snapshot |
|---|---|
| Vite build | موفق |
| TypeScript `tsc --noEmit` | دو خطا |
| Frontend unit tests | 11/11 موفق گزارش شده |
| .NET xUnit | 11 تست موجود گزارش شده |
| Python conformance | 26 تست گزارش شده |
| Native sqlite-vec/live integration | نیازمند verification |
| .NET build/test در محیط بررسی‌شده | اجرا/تأیید نشده |
| SQL Server/Ollama/Tesseract/E2E | exit gateهای باز |

نتایج فوق گزارش snapshot هستند؛ پیش از اتکا، تست‌ها را روی HEAD فعلی اجرا و خروجی واقعی را ثبت کنید.

## 5. Pre-Step 0 — کارهای اجباری قبل از توسعه

1. استخراج DDL واقعی SQL Server و حل اختلاف Migration 003 و table count.
2. رفع دو خطای TypeScript در `AdminFoldersView.tsx` و اجرای `tsc --noEmit`.
3. تعیین تکلیف OPEN-010 (retry/backoff/poison job)، OPEN-015 (document classification) و OPEN-016 (file limits/types/encrypted/corrupt PDFs) یا ثبت تصمیم موقت با scope روشن.

## 6. Roadmap اجرایی اولویت‌بندی‌شده

| اولویت | کار | خروجی مورد انتظار |
|---:|---|---|
| 0 | Pre-Step 0 | DDL تأییدشده، TS clean، تصمیمات blocker |
| 1 | Folder Mapping | Migration پیشنهادی 004، API/service/UI، isolation tests |
| 2 | Document Intake | API، validation، authorization و metadata |
| 3 | Local Storage | path امن، no accidental overwrite، SHA-256 و size verification |
| 4 | Versioning/Idempotency | نسخه سند، duplicate handling، cleanup/recovery |
| 5 | Durable SQL Queue | ثبت job پایدار و پاسخ سریع 202 |
| 6 | .NET BackgroundService | FIFO، یک worker، یک سند در لحظه، recovery |
| 7 | Python processing integration | OCR، extraction، chunking، embedding و sqlite-vec |
| 8 | Secure RAG | authorization revalidation، evidence، prompt-injection defense، audit |
| 9 | Independent Report Worker | صف/worker مستقل و Hybrid Option B |
| 10 | Contract domain | Company، Contract، Department، renewals، guarantees، payments و lifecycle |
| 11 | Agent + demo hardening | پنج PC، E2E، backup/restore و runbook |

## 7. تصمیمات جزئی و مرزهای scope

- Folder mapping برای هر user و هر project مستقل است؛ چند کاربر می‌توانند به یک پروژه پوشه‌های مختلف بدهند.
- فایل‌ها فعلاً روی Windows Local File System ذخیره شوند؛ MinIO/S3 اضافه نشود.
- Broker جدید اضافه نشود؛ SQL queue کافی است.
- Ingestion و report generation دو pipeline مستقل‌اند.
- Ingestion در HTTP request نباید OCR یا LLM اجرا کند.
- گزارش مدیریتی می‌تواند داده سیستم و تحلیل AI را ترکیب کند، اما این دو باید صریحاً جدا باشند.
- برای demo، Agent از API استفاده می‌کند و دسترسی شبکه به پنج PC تست محدود می‌شود.
- AI-generated action تا approval انسانی pending می‌ماند و assignee آن NULL است.
- Legacy stack در root را حذف نکنید و قابلیت جدید روی آن نسازید.

## 8. Open Decisions / Risk Register

| ID | موضوع باز |
|---|---|
| OPEN-001 | DDL واقعی Migration 003 و اختلاف شمارش جدول |
| OPEN-003 | Agent packaging، watch، offline retry، rename/delete |
| OPEN-008 | Graph RAG؛ در Phase A دیتابیس graph اضافه نشود |
| OPEN-010 | retry/backoff و poison job |
| OPEN-011 | قالب خروجی و retention گزارش |
| OPEN-012 | گزارش دستی یا زمان‌بندی‌شده |
| OPEN-013 | ماتریس نقش‌ها |
| OPEN-014 | چرخه عمر پروژه |
| OPEN-015 | طبقه‌بندی اسناد |
| OPEN-016 | محدودیت اندازه/نوع فایل و PDF رمزدار/خراب |
| OPEN-017 | retention و deletion |
| OPEN-018 | backup/restore و RPO/RTO |
| OPEN-019 | استقرار Windows/IIS |
| OPEN-020 | SLA |
| OPEN-021 | scope قرارداد در Phase A |
| OPEN-022 | مرجع authoritative ادارات |
| OPEN-023 | داده synthetic |
| OPEN-024 | scope مدیر سازمان |

موضوعات تکمیلی نیازمند تصمیم: precedence در RBAC/ABAC، اصطلاح مبهم ABAP، سلسله‌مراتب Department، دسترسی مدیران به محتوای محرمانه، فرمول‌های قرارداد، legal hold، encryption/key management، scope/consent برای Outlook و NFRهای deployment.

## 9. دستور شروع برای مهندس/Agent بعدی

1. `AGENTS.md` و اسناد مرجع معماری/roadmap/ADR را بخوان.
2. HEAD واقعی branch را مشخص کن؛ snapshot این سند را حقیقت امروز فرض نکن.
3. `git status`، commit history، migrations و ساختار solution را بررسی کن.
4. Pre-Step 0 را بدون توسعه feature جدید انجام بده.
5. قبل از هر migration، DDL زنده را استخراج و diff کن.
6. برای هر تغییر، تست و مستندات متناظر اضافه کن.
7. در پایان، build/testهای واقعاً اجراشده، خطاها، تغییرات فایل و ریسک‌های باز را گزارش کن.

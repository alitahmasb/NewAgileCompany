# Project 360 — Master Handoff

> سند مرجع انتقال پروژه به یک حساب ChatGPT دیگر  
> مخزن مرجع: https://github.com/alitahmasb/NewAgileCompany  
> شاخه انتقال: `docs/project360-handoff-2026-12-15`  
> شاخه اصلی: `main`  
> آخرین snapshot بررسی‌شده: `078e2cc6257b9f765a1f8d6941be92bcd55d0637` (2026-12-15)

## 1. هدف و تعریف محصول

Project 360 (نام قبلی: ITProjectCopilot) یک سامانه سازمانی برای مدیریت دانش و اطلاعات پروژه‌های فناوری اطلاعات است؛ یک Digital Brain برای هر پروژه که اسناد، قراردادها، جلسات، اقدامات، ریسک‌ها، تصمیم‌ها و گزارش‌های مدیریتی را در یک چرخه قابل ردیابی و مبتنی بر شواهد به هم متصل می‌کند.

خروجی مورد انتظار صرفاً یک چت‌بات RAG نیست. سامانه باید به متخصصان IT در اجرای روزمره کمک کند و در نبود متخصص نیز اطلاعات معتبر و گزارش مدیریتی قابل اتکا ارائه دهد. گزارش باید بین Factهای استخراج‌شده از داده‌های سیستم و تحلیل/پیشنهاد AI تمایز روشن داشته باشد.

## 2. دامنه کسب‌وکار

- پروژه‌های Type A: پروژه‌های داخلی؛ الزام قرارداد پیمانکاری ندارند.
- پروژه‌های Type B: پروژه‌های برون‌سپاری‌شده؛ دارای شرکت/پیمانکار و چرخه قرارداد، الحاقیه، ضمانت، پرداخت و خاتمه.
- موجودیت‌های اصلی: سازمان/اداره، کاربر و نقش، پروژه، عضویت پروژه، سند و نسخه سند، قطعه متن و شواهد، جلسه، اقدام، ریسک، تصمیم، شرکت، قرارداد، الحاقیه، ضمانت، برنامه و سابقه پرداخت، گزارش و Job پردازش.
- هر قرارداد می‌تواند با چند اداره مرتبط باشد و هر اداره می‌تواند در چند قرارداد حضور داشته باشد؛ رابطه Contract و Department چندبه‌چند است.
- Company موجودیتی مستقل و قابل استفاده مجدد است و می‌تواند طرف چند قرارداد با موضوعات و ادارات متفاوت باشد.
- قرارداد باید چرخه عملیاتی/مالی/حقوقی را پوشش دهد: تمدید و الحاقیه، مبلغ و ارز، تاریخ شروع/اثر/پایان، مهلت پرداخت و جریمه تأخیر، برنامه اقساط و سوابق پرداخت، ضمانت‌نامه/سپرده، شرایط فسخ، ادارات مرتبط، کارشناس بانک، متخصص IT، مدیر پروژه، شرکت/پیمانکار، طرف‌های مرتبط و پیوست‌ها. داده‌های تکرارشونده باید مدل مستقل داشته باشند، نه فیلدهای تخت و محدود.

## 3. معماری مرجع و فناوری

| لایه | فناوری/تصمیم |
|---|---|
| Frontend | React 19، Vite 8، TypeScript، Tailwind CSS v4 |
| Backend اصلی | ASP.NET Core / .NET 8 |
| داده عملیاتی | SQL Server؛ منبع حقیقت داده کسب‌وکار، هویت، مجوز، metadata، lifecycle، audit و jobها |
| پردازش AI داخلی | Python FastAPI |
| مدل محلی | Ollama؛ Generation فعلی `qwen3.5:4b` |
| Embedding | `qwen3-embedding:0.6b`، dimension پروفایل 1024 |
| Vector store | SQLite + sqlite-vec در PoC؛ مالک متن کامل chunk و embedding |
| فایل | Windows Local File System در Phase A |
| پردازش ناهمگام | SQL-backed durable queue + .NET BackgroundService |

SQL Server مالک metadata و lifecycle اسناد و chunkهاست؛ SQLite/sqlite-vec فقط vector store مجزا و مالک full chunk text و embedding است. Vector store مرجع authorization نیست.

### مرزبندی Legacy

فایل‌ها و اجزای Legacy در root مانند `server.ts`، Express/Drizzle/Postgres/pgvector/Firebase/Gemini صرفاً Preview محسوب می‌شوند و runtime مرجع نیستند. قابلیت جدید روی آن‌ها توسعه داده نشود و بدون impact analysis و تأیید صریح حذف نشوند.

## 4. تصمیمات معماری قطعی

1. **ادامه روی مخزن موجود:** فقط `alitahmasb/NewAgileCompany`. مخزن جدید ITProjectCopilot ساخته نشود.
2. **ADRها:** ADRهای 001 تا 012 immutable هستند. ADRهای جدید از 013 به بعد؛ ADRها حذف یا renumber نشوند.
3. **SQL Server SoT:** هویت، دسترسی، داده‌های کسب‌وکار، metadata، lifecycle، audit و queueهای durable در SQL Server.
4. **ذخیره فایل:** فایل‌ها در Windows Local File System؛ MinIO/S3 و Storage Adapter انتزاعی در Phase A اضافه نشوند مگر الزام واقعی.
5. **Document Intake:** API فایل را دریافت و persist می‌کند، job پایدار SQL ثبت می‌کند و سریع `202 Accepted` برمی‌گرداند؛ OCR/LLM در request اجرا نشود.
6. **Document processing:** صف SQL پایدار و .NET BackgroundService؛ شروع با یک worker و پردازش FIFO، یک سند در لحظه، با crash recovery و retry محدود.
7. **بدون Message Broker جدید:** برای Phase A از SQL موجود استفاده شود.
8. **Report Processing مستقل:** صف SQL و BackgroundService جدا از ingestion؛ تولید گزارش نباید ingestion را مسدود کند.
9. **گزارش Hybrid، گزینه B:** داده قطعی سیستم و تحلیل AI جدا و قابل تشخیص؛ پیشنهاد AI هرگز به‌عنوان Fact نمایش داده نشود.
10. **Agent در دمو:** Agent فایل را از طریق API .NET ارسال می‌کند. برای دمو، احراز هویت اختصاصی token/certificate برای Agent فعلاً لازم نیست؛ دسترسی شبکه به پنج PC تست محدود و اعتبارسنجی سمت سرور حفظ شود.
11. **Folder Mapping:** نگاشت پوشه به پروژه، per-user و per-project است. چند کاربر می‌توانند پوشه‌های محلی جداگانه را به یک پروژه وصل کنند؛ یک کاربر نیز می‌تواند پوشه‌های مختلف را به پروژه‌های مختلف نگاشت کند.
12. **RAG security:** ترتیب Authorization First → Retrieval Second → LLM Third. SQL Server مجوز را تعیین می‌کند؛ vector store فقط candidate retrieval انجام می‌دهد و مجوز پیش از ارائه context به LLM دوباره اعتبارسنجی می‌شود.
13. **AI action proposal:** پیشنهاد AI در وضعیت pending approval باقی می‌ماند؛ assignee تا تأیید انسانی NULL است.
14. **اولویت دمو:** جریان انتها‌به‌انتها، اطلاعات منسجم، شواهد قابل ردیابی، عملکرد عملیاتی و گزارش مدیریتی معتبر بر افزایش تعداد قابلیت‌ها یا پیچیدگی معماری مقدم است.

## 5. جریان‌های اصلی هدف

### 5.1 دریافت و پردازش سند
1. کاربر/Agent از طریق API مجاز فایل را ارسال می‌کند.
2. .NET اعتبارسنجی، محدودیت اندازه/نوع، مسیر امن، عدم overwrite ناخواسته، SHA-256 و metadata را اعمال می‌کند.
3. فایل در Local File System ذخیره و رکوردهای SQL و durable job ثبت می‌شوند.
4. API با `202 Accepted` و شناسه job پاسخ می‌دهد.
5. Worker سند را FIFO برمی‌دارد، وضعیت job را ثبت می‌کند و پردازش را به Python داخلی واگذار می‌کند.
6. OCR، استخراج متن، chunking و embedding انجام می‌شود.
7. metadata/lifecycle در SQL و متن کامل chunk/embedding در SQLite/sqlite-vec ذخیره می‌شود.
8. وضعیت نهایی، خطاها و retryها قابل مشاهده و audit هستند.

### 5.2 RAG
1. هویت و مجوز از مسیر معتبر .NET/SQL تعیین می‌شود.
2. فقط محدوده مجاز برای retrieval استفاده می‌شود.
3. نتایج vector به‌عنوان candidate تلقی می‌شوند.
4. مجوز و تعلق هر سند/قطعه مجدداً با SQL بررسی می‌شود.
5. فقط شواهد مجاز به LLM داده می‌شود.
6. پاسخ باید citation/evidence داشته باشد و در برابر prompt injection اسناد غیرقابل اعتماد مقاوم باشد.

### 5.3 گزارش مدیریتی
- Report Job در صف مستقل ثبت می‌شود.
- Worker مستقل گزارش را تولید می‌کند.
- Factهای سیستم و تحلیل AI در بخش‌های مجزا ارائه می‌شوند.
- خروجی، شواهد، زمان تولید، نسخه/دامنه داده و وضعیت job قابل پیگیری هستند.

## 6. امنیت و کنترل دسترسی

- SQL Server مرجع نهایی authorization است.
- در RAG، retrieval از vector store نباید مرز امنیتی تلقی شود.
- Audit برای عملیات حساس و تغییرات چرخه عمر لازم است.
- مسیر ذخیره‌سازی باید در برابر path traversal، overwrite و دسترسی خارج از root امن باشد.
- SHA-256 و اندازه فایل باید سمت سرور محاسبه/تأیید شوند.
- محتوای سند ورودی untrusted است؛ prompt injection و دستورهای داخل سند نباید policy سیستم را تغییر دهند.
- نقش‌ها و دامنه سازمانی/پروژه‌ای هنوز نیازمند تکمیل ماتریس RBAC/ABAC هستند.

## 7. اصول پیاده‌سازی

- قبل از تغییر، وضعیت واقعی کد و قرارداد API/DB را بخوان؛ مستندات به‌تنهایی اثبات وجود قابلیت نیستند.
- تغییرات کوچک، قابل build و قابل تست؛ از افزودن زیرساخت جدید بدون ضرورت خودداری کن.
- Migration را با DDL واقعی SQL Server تطبیق بده.
- تست‌های isolation، authorization، concurrency، retry، idempotency و failure recovery را متناسب با قابلیت اضافه کن.
- قراردادهای API، schema، ADR، roadmap و وضعیت پیاده‌سازی را هم‌زمان به‌روزرسانی کن.
- هیچ‌گاه قابلیت ناقص یا mock را به‌عنوان end-to-end عملیاتی معرفی نکن.

## 8. اسناد مرجع داخل مخزن

ابتدا این فایل‌ها را در شاخه اصلی و سپس در branch کاری بررسی کن:
- `AGENTS.md`
- `docs/product/vision-and-scope.md`
- `docs/architecture/solution-architecture.md`
- `docs/architecture/data-model.md`
- `docs/architecture/ADR-INDEX.md` و ADRهای 011 تا 017
- `docs/reviews/2026-12-14-project-360-reconciliation-and-roadmap.md`
- `docs/implementation/roadmap.md`
- `docs/implementation/backlog.md`
- `docs/security/security-model.md`
- `docs/testing/test-strategy.md`
- `docs/development/setup-and-workflows.md`
- `docs/product/bilingual-ui-requirements.md`

در صورت اختلاف، کد و DDL واقعی را برای وضعیت پیاده‌سازی ملاک بگیر؛ تصمیمات صریح کاربر و ADRهای پذیرفته‌شده را برای intent معماری ملاک قرار بده. اختلاف را ثبت کن، خودسرانه حل نکن.

## 9. Definition of Done برای Phase A

- مسیر Folder Mapping چندکاربره با authorization و تست isolation.
- دریافت سند قابل اعتماد، ذخیره امن، versioning/idempotency و job پایدار.
- پردازش پس‌زمینه با FIFO، recovery، retry محدود و observability.
- OCR/chunk/embed/vector end-to-end با metadata و authorization هماهنگ.
- RAG امن با evidence و revalidation.
- گزارش مستقل با queue/worker و جداسازی Fact از AI analysis.
- مدل قرارداد/شرکت/اداره متناسب با lifecycle واقعی.
- Agent و جریان دمو روی پنج PC، به‌همراه backup/restore و runbook.

---
این سند handoff است، نه جایگزین ADRها، کد یا بررسی وضعیت زنده مخزن.

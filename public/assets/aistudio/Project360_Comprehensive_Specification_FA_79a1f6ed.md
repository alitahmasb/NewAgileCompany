# سند جامع Project 360 / ITProjectCopilot

**نسخه 0.9 – پیش‌نویس جامع مبنا | ۱۴ دسامبر ۲۰۲۶**

## کنترل سند و قواعد قطعیت

نسخه 0.9 – پیش‌نویس جامع مبنا | تاریخ: ۱۴ دسامبر ۲۰۲۶ | محصول: Project 360 / ITProjectCopilot

این سند برای ایجاد Repository جدید و هدایت توسعه با Google AI Studio تهیه شده است. کد منبع در این مرحله بررسی نشده؛ بنابراین قابلیت‌های پیاده‌سازی‌نشده نباید به‌عنوان As-Is معرفی شوند.

| برچسب | معنا | قاعده |
|---|---|---|
| APPROVED | تصمیم صریح مالک محصول | الزام‌آور؛ بدون اجازه تغییر نده. |
| OBSERVED | واقعیت مشاهده‌شده در خروجی SQL | فقط به اندازه شواهد ادعا کن. |
| PROPOSED | طرح پیشنهادی | قبل از تبدیل به الزام، تأیید بگیر. |
| UNKNOWN | اطلاعات موجود نیست | حدس نزن؛ سؤال کن و بخش وابسته را متوقف کن. |
| CONFLICT | دو منبع ناسازگار | هر دو را ثبت و با استخراج مجدد حل کن. |

## ۱. خلاصه مدیریتی و هدف محصول

Project 360 / ITProjectCopilot یک سامانه سازمانی برای تجمیع، سازمان‌دهی، پردازش و تحلیل اطلاعات پروژه‌های فناوری اطلاعات است. سامانه باید به متخصصان IT کمک کند اطلاعات پراکنده پروژه را از اسناد و داده‌های عملیاتی استخراج و قابل جست‌وجو کند، اقدامات قابل پیگیری بسازد و گزارش مدیریتی مبتنی بر داده تولید کند.

اولویت نسخه نمایشی (Phase A) نمایش یک جریان End-to-End معتبر است: تعریف پروژه و اعضا، دریافت اسناد، پردازش غیرهم‌زمان، استخراج و ایندکس محتوا، بازیابی شواهد، تبدیل یافته‌ها به Action قابل بازبینی و تولید گزارش مدیریتی مستقل از Ingestion.

- ایجاد نمای واحد از اطلاعات پروژه‌ها و مستندات مرتبط.
- کاهش وابستگی گردش کار و گزارش‌سازی به حضور دائمی متخصص IT.
- قابل جست‌وجو و تحلیل کردن اسناد با مدل‌های محلی و شواهد قابل ردیابی.
- استخراج Action Candidate با تأیید انسانی قبل از تبدیل به اقدام قطعی.
- تولید گزارش ترکیبی از داده واقعی سیستم و تحلیل AI؛ این دو باید قابل تفکیک باشند.
- نمایش وضعیت پردازش، خطاها، تاریخچه و قابلیت بازیابی عملیات.

خارج از هدف Phase A: زیرساخت توزیع‌شده پیچیده، Message Broker جدید، جایگزینی SQL Server با PostgreSQL، استفاده از Firebase/Supabase یا Node.js/Express، MinIO/S3 و احراز هویت اختصاصی Agent با Token/Certificate؛ مگر با تصویب صریح مالک محصول.

## ۲. دامنه، کاربران و دسترسی

| نقش مفهومی | مسئولیت | وضعیت |
|---|---|---|
| مدیر سامانه | مدیریت کاربران، نقش‌ها و تنظیمات | ماتریس مجوز نهایی نامشخص |
| مالک/مدیر پروژه | مدیریت اطلاعات پروژه و اعضا | owner و project_members در Schema مشاهده شده |
| متخصص IT | بررسی اسناد، اقدامات، شواهد و گزارش‌ها | نقش عملیاتی اصلی دمو |
| مدیر/ناظر | گزارش مدیریتی و وضعیت پروژه‌ها | دامنه دسترسی باید تعیین شود |
| Agent | پایش پوشه‌های انتخاب‌شده و ارسال فایل | جزئیات نصب/پروتکل نامشخص |

دسترسی پروژه باید در Backend کنترل شود. دریافت project_id از Client به‌معنی مجاز بودن کاربر نیست. در هر Endpoint حساس، عضویت و مجوز پروژه باید سمت سرور بررسی شود.

## ۳. نیازمندی‌های عملکردی

| شناسه | قابلیت | شرح | شواهد/وضعیت |
|---|---|---|---|
| FR-001 | مدیریت پروژه | ایجاد، مشاهده، ویرایش و چرخه وضعیت پروژه | جدول projects مشاهده شده؛ API نامشخص |
| FR-002 | عضویت پروژه | افزودن، غیرفعال‌سازی و فعال‌سازی مجدد با تاریخچه | Schema و Constraint مشاهده شده |
| FR-003 | Folder Mapping | نگاشت پوشه محلی هر کاربر به پروژه؛ چند کاربر می‌توانند پوشه جدا به یک پروژه وصل کنند | تصمیم مصوب |
| FR-004 | دریافت سند | Agent فایل را از API ارسال کند؛ سرور اعتبارسنجی و ذخیره کند | تصمیم مصوب |
| FR-005 | پاسخ غیرهم‌زمان | پس از ثبت فایل و Job، API پاسخ 202 بدهد | تصمیم مصوب |
| FR-006 | صف سند | Queue پایدار SQL Server و .NET BackgroundService | تصمیم مصوب؛ جدول Queue در Schema فعلی دیده نشده |
| FR-007 | ترتیب پردازش | یک Worker، FIFO، یک سند در لحظه در دمو | تصمیم مصوب |
| FR-008 | نسخه سند | ثبت نسخه، SHA-256، اندازه و metadata استخراج | document_versions موجود؛ رفتار کد نامشخص |
| FR-009 | Chunking/Indexing | تقسیم متن و ثبت وضعیت قطعات | document_chunks موجود؛ متن Chunk در Schema ارائه‌شده نیست |
| FR-010 | RAG | پرسش روی اسناد با بازیابی قطعات و تولید پاسخ محلی | هدف؛ پیاده‌سازی تأیید نشده |
| FR-011 | Graph RAG | مدل‌سازی ارتباطات معنایی در صورت تأیید ارزش و دامنه | جزئیات و Storage نامشخص |
| FR-012 | Action | استخراج Action Candidate از منابع مختلف | source_type در actions مشاهده شده |
| FR-013 | بازبینی انسانی | AI Candidate بدون تأیید، Approved نشود | قواعد بخشی در Check Constraint دیده شده |
| FR-014 | تاریخچه Action | ثبت تغییرات مهم و actor/time | action_history موجود |
| FR-015 | گزارش | ترکیب داده واقعی سیستم و تحلیل AI | انتخاب مصوب گزینه B |
| FR-016 | صف گزارش | Queue و Worker مستقل از Ingestion | تصمیم مصوب |

## ۴. نیازمندی‌های غیرعملکردی

| شناسه | موضوع | الزام |
|---|---|---|
| NFR-001 | قابلیت اطمینان | ثبت فایل و Job باید اتمیک یا دارای جبران/بازیابی باشد. |
| NFR-002 | پایداری | Queueهای سند و گزارش در SQL Server پایدار باشند. |
| NFR-003 | امنیت فایل | مسیر فقط توسط سرور ساخته شود؛ Path Traversal و overwrite ناخواسته ممنوع. |
| NFR-004 | یکپارچگی | سرور SHA-256 و Byte Size را خودش محاسبه کند. |
| NFR-005 | ایزولاسیون | کاربر فقط پروژه‌ها و اسناد مجاز را ببیند. |
| NFR-006 | ممیزی | عملیات حساس با actor و UTC timestamp ثبت شوند. |
| NFR-007 | بازیابی | Retry کنترل‌شده؛ Retry بی‌نهایت ممنوع. |
| NFR-008 | مشاهده‌پذیری | Correlation ID و JobId در API، Queue و Worker ردیابی شوند. |
| NFR-009 | حریم داده | مدل و Embedding محلی؛ ارسال اسناد به بیرون بدون تأیید ممنوع. |
| NFR-010 | نگهداری | راهکار ساده و قابل تست؛ از overengineering پرهیز شود. |

## ۵. معماری هدف و فناوری‌های مصوب

| لایه | فناوری/تصمیم | وضعیت و محدودیت |
|---|---|---|
| Backend API | ASP.NET Core / .NET 8 | مصوب؛ Node.js/Express جایگزین نشود |
| Database | Microsoft SQL Server | مصوب؛ PostgreSQL جایگزین نشود |
| AI processing | Python | مصوب؛ قرارداد ارتباط با .NET باید تعیین شود |
| LLM | Ollama و مدل محلی | مصوب؛ نام/نسخه مدل نامشخص |
| Embedding | مدل محلی | مصوب؛ مدل و ابعاد نامشخص |
| Vector PoC | SQLite / sqlite-vec | تصمیم PoC؛ مرز مالکیت داده باید مشخص شود |
| Document Storage | Windows local file system | مصوب؛ MinIO/S3 اضافه نشود |
| Document Worker | .NET BackgroundService | مصوب؛ یک Worker و FIFO در دمو |
| Report Worker | BackgroundService مستقل | Queue SQL مستقل؛ بدون Message Broker |
| Frontend | نامشخص | Framework/version را خودسرانه انتخاب نکن |
| Deployment | Windows/local network | IIS/Windows Service/container نیازمند تأیید |

نمودار منطقی هدف: Browser/Web UI → ASP.NET Core API ↔ SQL Server. API فایل را در Windows Local File System ذخیره و Job را در SQL ثبت می‌کند. Document BackgroundService پردازش سند را اجرا می‌کند و در صورت نیاز با Python، Ollama و SQLite/sqlite-vec تعامل دارد. Report BackgroundService از Queue جداگانه استفاده می‌کند و داده ساختاریافته و شواهد اسناد را برای تولید گزارش ترکیب می‌کند. Agent روی رایانه کاربر فقط از طریق API فایل ارسال می‌کند.

- Project Management مسئول پروژه، مالک، وضعیت، اعضا و دسترسی است.
- Identity & Access مسئول کاربران، نقش‌ها و Audit است.
- Document Intake فقط اعتبارسنجی، ذخیره، metadata و ثبت Job را انجام می‌دهد؛ LLM در مسیر HTTP اجرا نشود.
- Document Processing استخراج، نسخه‌سازی، Chunking و Indexing را انجام می‌دهد.
- Action Management مسئول بازبینی، تخصیص، وضعیت و تاریخچه است.
- Report Processing مستقل از Document Processing است.
- Agent به DB یا مسیر ذخیره‌سازی سرور دسترسی مستقیم ندارد.

## ۶. معماری دریافت و پردازش اسناد

- Folder Mapping به‌صورت user-specific و project-specific تعریف شود.
- Agent فایل را به API می‌فرستد؛ مجوز پروژه و کاربر سمت سرور بررسی می‌شود.
- نوع فایل، پسوند، Content-Type، حجم و نام اعتبارسنجی شود.
- SHA-256 و اندازه فایل در سمت سرور محاسبه شود؛ به مقادیر اعلام‌شده Agent اعتماد نشود.
- فایل با مسیر امن و غیرقابل حدس ذخیره شود؛ overwrite تصادفی ممنوع.
- رکورد سند/نسخه و Job پایدار ثبت شود؛ orphan file/job با جبران و cleanup کنترل‌شده مدیریت شود.
- API پاسخ 202 Accepted و JobId برگرداند؛ پردازش سند در درخواست HTTP انجام نشود.
- Worker در دمو یک سند در هر لحظه و به ترتیب FIFO پردازش کند.

| موضوع | الزام |
|---|---|
| Persistence | Queue در SQL Server؛ حافظه Worker منبع حقیقت نیست. |
| Claim | برداشت Job اتمیک باشد تا دو Worker یک Job را هم‌زمان اجرا نکنند. |
| States | Queued، Processing، Processed، Failed در Schema اسناد مشاهده شده. |
| Recovery | Jobهای Processing مانده پس از Crash باید قابل بازیابی باشند. |
| Retry | تعداد تلاش، backoff و poison job باید تعیین شود. |
| Observability | زمان شروع/پایان، مدت، خطا، attempt و correlation ثبت شود. |

document_versions شامل file_name، source_sha256، byte_size، extracted_char_count، extraction_engine/version، needs_worklist_review، processing_status و processing_error است. document_chunks شامل document_id، version_id، chunk_index، content_sha256، char_count و index_status است. محل ذخیره متن کامل Chunk در Schema فعلی مشاهده نشده و باید تعیین شود.

## ۷. طراحی AI، RAG و Graph RAG

- LLM از طریق Ollama و به‌صورت محلی اجرا شود.
- Embedding محلی تولید شود.
- اسناد محرمانه بدون مجوز صریح به API بیرونی ارسال نشوند.
- پاسخ مبتنی بر سند تا حد امکان به سند، نسخه و Chunk متصل باشد.
- AI نباید داده یا اقدام فرضی را واقعیت سیستم معرفی کند.
- در نبود شواهد کافی، مدل باید صریحاً کمبود شواهد را اعلام کند.
- در تعارض دو سند/نسخه، تعارض گزارش شود؛ مدل خودسرانه یکی را انتخاب نکند.
- دسترسی Retrieval باید project-scoped باشد.
- Prompt Injection داخل سند به‌عنوان محتوای غیرقابل اعتماد تلقی شود.

جریان RAG پیشنهادی: پرسش → احراز هویت و مجوز پروژه → نرمال‌سازی/تشخیص Intent → Embedding محلی → Vector Retrieval → فیلتر metadata و مجوز → انتخاب Evidence → ساخت Prompt → Ollama → پاسخ همراه شواهد و عدم قطعیت → ثبت Audit/Telemetry.

Graph RAG در برنامه مطرح شده اما مدل گراف، Entity/Relation schema، موتور ذخیره‌سازی و معیار ارزش افزوده مشخص نیست. در Phase A دیتابیس گراف یا زیرساخت جدید اضافه نکن. ابتدا طرح حداقلی و معیار مقایسه با Vector RAG را برای تأیید ارائه کن.

| پارامتر | وضعیت |
|---|---|
| LLM name/version | UNKNOWN |
| Embedding name/version/dimensions | UNKNOWN |
| Chunk size/overlap | UNKNOWN؛ با داده واقعی ارزیابی شود |
| Top-K/threshold/reranking | UNKNOWN |
| Dataset ارزیابی | باید پرسش/پاسخ مرجع و معیار groundedness تعریف شود |

## ۸. مدیریت Action و بازبینی

| فیلد | مقادیر/قواعد مشاهده‌شده |
|---|---|
| status | Cancelled, Completed, Delayed, Blocked, InProgress, Open |
| priority | Low, Medium, High, Critical |
| source_type | Document, Contract, Meeting, Email, Manual |
| review_status | Rejected, Approved, PendingApproval, NotRequired |
| confidence | NULL یا مقدار بین 0 و 1 |
| PendingApproval | assigned_to_user_id باید NULL باشد |

- Action دستی و AI Candidate باید قابل تشخیص باشند.
- AI Candidate بدون بازبینی انسانی به اقدام Approved/قابل اجرا تبدیل نشود.
- actor، timestamp، نتیجه و توضیح بازبینی ثبت شود.
- شواهد استخراج‌شده همراه Action نگهداری شوند.
- تغییرات مهم در action_history ثبت شوند.
- State transition و نقش مجاز هر Transition در State Machine و تست تعریف شود.

Schema actions شامل title، description، status، priority، assigned_to_user_id، owner_name، due_date، source_type، source_reference، evidence_text، confidence، is_ai_candidate، review_status، created_by_user_id، reviewed_by_user_id و reviewed_at_utc است. action_history نیز فیلدهای مقادیر قبلی/جدید و actor/time را نگهداری می‌کند.

## ۹. گزارش‌سازی

تصمیم مصوب: گزارش ترکیبی از داده واقعی ثبت‌شده در سامانه و تحلیل/نتیجه‌گیری AI باشد (گزینه B). تولید گزارش از Ingestion/Document Processing جدا باشد و صف و Worker مستقل داشته باشد؛ بدون Message Broker و با SQL Server موجود.

- Report API مجوز و ورودی را اعتبارسنجی و ReportJob را در Queue مستقل ثبت کند.
- درخواست HTTP فقط JobId/Accepted برگرداند.
- Report Worker داده ساختاریافته را از SQL Server می‌خواند.
- شواهد مرتبط از اسناد بازیابی می‌شود.
- AI تحلیل را تولید می‌کند؛ خروجی اعتبارسنجی و ذخیره می‌شود.
- داده قطعی SQL از تحلیل AI جدا باشد.
- گزارش زمان تهیه، محدوده پروژه، فیلترها و محدودیت داده را نشان دهد.
- Report Worker نباید Document Worker را مسدود کند.

| بخش گزارش | منبع |
|---|---|
| مشخصات و تاریخ گزارش | داده سیستمی |
| وضعیت پروژه و پیشرفت | SQL Server |
| اقدامات و سررسیدها | SQL Server |
| اسناد و شواهد | SQL Server + Document index |
| ریسک‌ها و تأخیرها | AI مبتنی بر داده و شواهد |
| پیشنهادها | AI با برچسب پیشنهاد، نه واقعیت |
| محدودیت‌ها/تعارض داده | سیستم + AI |

## ۱۰. وضعیت فعلی دیتابیس (OBSERVED)

خروجی Row Count اخیر ۱۴ جدول و مجموع ۷۳ رکورد را نشان داده است. خروجی قبلی در مکالمه ۲۰ جدول/۱۶۹ ستون اعلام کرده بود؛ این تعارض هنوز حل نشده و شمارش نهایی باید با استخراج مجدد روی دیتابیس صحیح تثبیت شود.

| جدول | تعداد رکورد |
|---|---|
| action_history | 10 |
| actions | 4 |
| AppAuthenticationAudit | 43 |
| AppExternalIdentities | 0 |
| AppRoles | 5 |
| AppSchemaVersions | 3 |
| AppUserRoles | 2 |
| AppUsers | 2 |
| document_chunks | 0 |
| document_versions | 0 |
| documents | 0 |
| project_member_history | 2 |
| project_members | 2 |
| projects | 2 |
| مجموع | 73 |

Stored Procedures، Views و User Defined Functions در خروجی هر کدام صفر ردیف داشتند. Trigger کاربری نیز در خروجی قبلی صفر گزارش شد. این موارد فقط درباره خروجی Query اجراشده معتبرند.

- جداول مشاهده‌شده: projects، project_members، project_member_history، AppUsers، AppRoles، AppUserRoles، AppExternalIdentities، AppAuthenticationAudit، actions، action_history، documents، document_versions، document_chunks و AppSchemaVersions.
- ۲۴ FK constraint یکتا و ۲۵ mapping ستونی در خروجی قبلی گزارش شده؛ اختلاف به دلیل FK مرکب document_chunks است.
- تمام FKهای گزارش‌شده enabled و trusted بوده‌اند.
- AppAuthenticationAudit.UserId دارای ON DELETE SET_NULL است.
- AppExternalIdentities و AppUserRoles با حذف User به‌صورت CASCADE حذف می‌شوند.
- ۱۰ Identity column، ۲۳ Check Constraint و ۵۴ Default Constraint در خروجی قبلی گزارش شده‌اند؛ شمارش باید دوباره تأیید شود.
- ۵۷ ردیف Index به معنی ۵۷ ایندکس مستقل نیست؛ خروجی به ازای هر ستون Index یک ردیف دارد.

| ریسک | شرح |
|---|---|
| DBR-001 | دو FK مستقل document_versions به documents و projects تضمین نمی‌کند Project نسخه با Project سند یکسان باشد. |
| DBR-002 | project_members.role_code در Schema ارائه‌شده FK به AppRoles ندارد؛ ماهیت آن باید تعیین شود. |
| DBR-003 | دامنه مقادیر classification مشخص نیست. |
| DBR-004 | متن Chunk در document_chunks مشاهده نشده؛ محل ذخیره آن باید مشخص شود. |
| DBR-005 | Queue مستقل سند/گزارش در فهرست ۱۴ جدول فعلی دیده نمی‌شود؛ ممکن است هنوز ایجاد نشده باشد. |
| DBR-006 | Unique(document_id,id) در document_versions ممکن است زائد باشد؛ بدون بررسی Query حذف نشود. |
| DBR-007 | تعارض شمارش ۱۴/۲۰ جدول باید با استخراج مجدد حل شود. |

تعریف CK_actions_review_gate در خروجی قبلی بریده شده است. تا دریافت تعریف کامل، منطق آن نباید بازنویسی یا قطعی تلقی شود.

## ۱۱. حوزه قراردادها و اطلاعات سازمانی

مدل قرارداد باید چرخه عمر عملیاتی، مالی و حقوقی کامل را پوشش دهد؛ صرفاً عنوان و مبلغ کافی نیست.

- مشخصات پایه قرارداد، شماره/عنوان، موضوع و وضعیت.
- Company/پیمانکار موجودیت مستقل و قابل استفاده مجدد باشد؛ هر شرکت می‌تواند چند قرارداد داشته باشد.
- Contract و Department رابطه چندبه‌چند داشته باشند؛ یک قرارداد می‌تواند به چند اداره/واحد بانک مربوط باشد.
- مبلغ، تاریخ شروع، تاریخ مؤثر و سایر تاریخ‌های قراردادی.
- تمدیدها و الحاقیه‌ها به‌صورت داده‌های تکرارشونده مستقل.
- ضمانت‌نامه‌ها و سپرده‌های تضمین با مبلغ، نوع، اعتبار و وضعیت.
- برنامه اقساط/پرداخت و تاریخچه پرداخت به‌صورت رکورد مستقل.
- سررسید پرداخت، جریمه دیرکرد و شرایط تأخیر.
- شرایط و بندهای فسخ و خاتمه.
- کارشناس/نماینده بانک، کارشناس IT قرارداد، مدیر پروژه و طرف‌های مرتبط.
- اطلاعات شرکت/پیمانکار و نشانی.
- پیوست‌ها و اسناد مرتبط.

تمدید، ضمانت‌نامه، پرداخت، طرف مرتبط و پیوست نباید در ستون‌های شماره‌دار یا یک متن تخت ذخیره شوند. Contract–Department باید جدول واسط داشته باشد. Company مستقل باشد. مبالغ Decimal با Precision/Scale و واحد پول روشن ذخیره شوند. این جداول در Schema فعلی مشاهده نشده‌اند؛ بنابراین نیازمندی/توسعه آینده‌اند، نه قابلیت موجود.

## ۱۲. API و قراردادهای ارتباطی

Endpointهای واقعی هنوز از کد استخراج نشده‌اند. جدول زیر دامنه قراردادهای موردنیاز است، نه فهرست APIهای موجود.

| دامنه | عملیات موردنیاز | قید |
|---|---|---|
| Authentication | Login/Logout/Current User | Audit و عدم افشای جزئیات حساس |
| Projects | List/Get/Create/Update | Project authorization |
| Project Members | Add/Deactivate/Reactivate | actor و history |
| Folder Mappings | Create/List/Update/Disable | user-specific و project-specific |
| Document Intake | Upload/Submit | 202 Accepted، JobId، validation، idempotency |
| Document Status | Get status | وضعیت، خطا و زمان‌ها |
| Actions | Create/List/Update/Assign/Review | State transition و history |
| AI/RAG | Ask/Search/Evidence | Project scope و citation |
| Reports | Create job/Get status/Get result | Queue مستقل |
| Health/Admin | Health/Readiness | عدم افشای secrets |

نمونه الگوی پاسخ پیشنهادی: Success دارای data و correlationId؛ Accepted دارای jobId/status/statusUrl/correlationId؛ Error بر پایه Problem Details. قرارداد نهایی باید در OpenAPI ثبت شود.

## ۱۳. Agent و Folder Mapping

- هر کاربر می‌تواند پوشه محلی خود را به پروژه نگاشت کند.
- نگاشت user-specific و project-specific باشد.
- چند کاربر می‌توانند پوشه‌های مستقل را به یک پروژه واحد نگاشت کنند.
- یک کاربر می‌تواند پوشه‌های متفاوتی برای پروژه‌های متفاوت داشته باشد.
- Agent فقط از API برای ارسال فایل استفاده کند؛ دسترسی مستقیم به DB یا storage سرور ممنوع.
- برای دمو Agent Token/Certificate اختصاصی وجود ندارد؛ شبکه به پنج رایانه تستی محدود است و اعتبارسنجی سمت سرور حفظ شود.

| موضوع | وضعیت باز |
|---|---|
| OS/نسخه Agent | UNKNOWN |
| نحوه نصب و اجرا | Installer/Windows Service/Tray app نامشخص |
| File Watch | Polling یا FileSystemWatcher نیازمند تصمیم |
| تشخیص تغییر | Hash/size/last-write و سیاست نسخه‌سازی باید تعیین شود |
| حذف/rename | رفتار سرور در حذف/تغییرنام نامشخص |
| Offline/Retry | صف محلی، سقف Retry و رفتار قطع شبکه نامشخص |
| Upgrade | سیاست به‌روزرسانی Agent نامشخص |

## ۱۴. امنیت و حاکمیت داده

- احراز هویت و مجوز پروژه در Backend enforce شود.
- PasswordHash در API response یا Log ثبت نشود.
- Secrets و connection strings در Git نباشند.
- فایل‌ها از نظر نام، MIME، حجم و محتوا اعتبارسنجی شوند؛ پسوند کافی نیست.
- SQL Query پارامتری باشد.
- Log شامل متن کامل سند محرمانه، Password یا Token نباشد.
- Audit رویدادهای ورود، رد دسترسی و عملیات حساس را ثبت کند.
- Prompt Injection در اسناد نباید سیاست یا ابزارهای مدل را تغییر دهد.
- Retrieval باید فیلتر دسترسی پروژه را اعمال کند.
- Backup و Restore SQL و فایل‌ها هماهنگ و آزمایش شود.

| تهدید | کنترل |
|---|---|
| دسترسی غیرمجاز | Authorization و تست cross-project |
| Path Traversal | Canonical path و Root محدود |
| Duplicate upload | Idempotency و سیاست versioning |
| Worker crash | Durable queue و recovery |
| Prompt injection | محتوای سند untrusted و ابزارهای محدود |
| RAG data leakage | Project filter در retrieval |
| Secret leakage | .gitignore و secret scanning |
| گزارش نادرست | تفکیک داده واقعی از استنتاج و evidence |

## ۱۵. مشاهده‌پذیری و عملیات

| حوزه | الزام |
|---|---|
| Structured logging | timestamp UTC، level، component، correlationId، jobId |
| Correlation | ردیابی از API تا Queue، Worker و Python |
| Metrics | Queued/Processing/Failed، زمان صف، زمان پردازش، نرخ خطا |
| Health checks | Liveness و Readiness؛ SQL Server و Ollama |
| Audit | ورود، تغییر Action، عضویت و عملیات حساس |
| Retention | سیاست نگهداری Log/Audit باید تعیین شود |

در نسخه دمو ابزار Observability جدید و سنگین اضافه نشود مگر نیاز عملی اثبات شود. ابتدا امکانات موجود .NET، SQL Server و محیط اجرا ارزیابی شود.

## ۱۶. تست و معیار پذیرش

| نوع تست | دامنه |
|---|---|
| Unit | Domain rules، state transitions، validation و versioning |
| Integration | SQL Server، FK/Constraint، Queue claim، تراکنش و API |
| Contract | OpenAPI و سازگاری Agent/API |
| E2E | Folder mapping تا Upload، Queue، Process، RAG و Report |
| Security | Cross-project، Path Traversal، فایل نامعتبر، SQL injection و secret leakage |
| Resilience | توقف Worker، قطع SQL/Ollama، retry، restart و recovery |
| Performance | آپلود، صف طولانی، زمان پردازش و هم‌زمانی |

- کاربر فاقد عضویت پروژه نتواند فایل یا اطلاعات آن پروژه را مشاهده/ارسال کند.
- Upload موفق بلافاصله 202 و JobId برگرداند و منتظر استخراج PDF نماند.
- Path Traversal نتواند فایل را خارج از Root ذخیره کند.
- SHA-256 و Byte Size در سمت سرور محاسبه شود.
- ارسال تکراری طبق سیاست idempotency/versioning مدیریت شود.
- با توقف Worker، Job از بین نرود و بعد از Restart بازیابی شود.
- در دمو فقط یک سند در لحظه پردازش شود.
- خطای استخراج به Failed منجر شود و صف را برای همیشه متوقف نکند.
- AI Candidate بدون تأیید انسانی Approved نشود.
- تغییرات مهم Action در history قابل مشاهده باشند.
- Report Worker از صف مستقل استفاده کند و Document Worker را مسدود نکند.
- گزارش داده SQL و تحلیل AI را تفکیک کند.
- RAG نتواند داده پروژه غیرمجاز را بازیابی کند.
- در نبود شواهد، AI کمبود شواهد را اعلام کند.
- Backup و Restore دیتابیس و فایل‌ها با موفقیت آزمایش شود.

## ۱۷. ایجاد Repository جدید و Git

Repository جدید ایجاد شود. نام پیشنهادی: ITProjectCopilot؛ نام نهایی و سطح دسترسی Private/Public باید توسط مالک محصول تأیید شود. هیچ Repository قبلی مبنای این کار نیست.

```text
ITProjectCopilot/\n├── docs/\n│   ├── 00-overview/\n│   ├── 01-architecture/ADR/\n│   ├── 02-database/schema/\n│   ├── 03-api/\n│   ├── 04-ai/\n│   ├── 05-operations/\n│   ├── 06-testing/\n│   └── decisions/\n├── src/\n│   ├── backend/\n│   ├── frontend/\n│   ├── agent/\n│   └── ai-processing/\n├── tests/unit/\n├── tests/integration/\n├── tests/e2e/\n├── scripts/\n├── .github/workflows/\n├── .gitignore\n├── README.md\n├── CONTRIBUTING.md\n└── copilot-instructions.md
```

- هیچ تغییر کد/مستند مهمی خارج از Git انجام نشود.
- قبل از کار، Branch و Working Tree بررسی شود.
- هر تغییر منطقی Commit مستقل و معنادار داشته باشد.
- Feature/Fix/Docs در Branch جدا توسعه یابد.
- Secrets، فایل دیتابیس محلی، PDF سازمانی، embedding cache و artifact حجیم Commit نشود.
- تغییر Schema با Migration/Script نسخه‌بندی‌شده انجام شود.
- قبل از Merge، Build و تست‌های مرتبط اجرا شود.
- تصمیم معماری مهم ADR داشته باشد.
- گزارش Task شامل فایل‌ها، Migration، تست، Build، Branch و Commit hash باشد.
- شکست Build/Test مانع اعلام Done است.

```text
feat(documents): add durable document intake queue\nfix(actions): enforce pending approval assignment rule\ndocs(architecture): record report worker isolation decision\ntest(rag): add cross-project retrieval authorization tests
```

CI حداقل restore، build، unit test و اعتبارسنجی format/analyzers را اجرا کند. Integration Test نیازمند SQL Server/Ollama با محیط کنترل‌شده اجرا شود. هیچ Secret در YAML یا Repository hardcode نشود.

## ۱۸. استانداردهای کدنویسی

- Backend با C# و .NET 8؛ Nullable Reference Types و async/await صحیح.
- CancellationToken در API و Workerها پشتیبانی شود.
- از .Result/.Wait در مسیر async اجتناب شود.
- Exception بلعیده نشود؛ خطاها قرارداد یکنواخت داشته باشند.
- مرزبندی Domain/Application/Infrastructure/Presentation فقط به اندازه پیچیدگی واقعی؛ از لایه‌های نمایشی پرهیز شود.
- SQL Server منبع حقیقت داده ساختاریافته است.
- تراکنش‌ها consistency بین ثبت فایل metadata و enqueue را حفظ کنند.
- انتخاب EF Core یا Dapper تا بررسی کد/تصمیم موجود قطعی نشود.
- Python ورودی/خروجی نسخه‌دار و اعتبارسنجی‌شده داشته باشد.
- Secrets خارج از Git و تنظیمات محیطی باشند.
- Frontend منطق امنیتی را به Client منتقل نکند.

## ۱۹. برنامه اجرای مرحله‌ای

| مرحله | خروجی | گیت پذیرش |
|---|---|---|
| Phase 0 | Repo، README، سند، ADR، skeleton و CI | Repo و ساختار تأیید؛ Build پایه |
| Phase 1 | Identity، Projects، Members، Authorization | تست مجوز و CRUD |
| Phase 2 | Agent/Mapping، Upload، storage، hash، SQL queue، 202 | Upload و recovery |
| Phase 3 | Worker FIFO، PDF extraction، versioning و chunking | تست یک سند در لحظه و restart |
| Phase 4 | Ollama، embedding، sqlite-vec، retrieval و evidence | پاسخ grounded و تست cross-project |
| Phase 5 | Action candidate، review gate و history | State transitions و audit |
| Phase 6 | Report queue و Worker مستقل | گزارش مستقل از ingestion |
| Phase 7 | امنیت، لاگ، backup/restore، runbook و E2E | دموی قابل تکرار روی پنج PC |

این ترتیب پیشنهادی بر اساس وابستگی فنی است؛ زمان‌بندی قطعی نیست و باید با مالک محصول تأیید شود.

## ۲۰. موارد باز؛ AI Studio حق حدس ندارد

| ID | موضوع | سؤال/اقدام |
|---|---|---|
| OPEN-001 | Schema count | چرا ۱۴ جدول در خروجی اخیر در برابر ۲۰ جدول قبلی؟ استخراج مجدد. |
| OPEN-002 | Frontend | Framework و نسخه دقیق چیست؟ |
| OPEN-003 | Agent | نوع برنامه، نصب، اجرا، File Watch، Offline queue و Upgrade چیست؟ |
| OPEN-004 | Python integration | ارتباط .NET و Python با چه قرارداد و مکانیزمی باشد؟ |
| OPEN-005 | Ollama | نام/نسخه مدل و سخت‌افزار هدف چیست؟ |
| OPEN-006 | Embedding | نام/نسخه و ابعاد بردار چیست؟ |
| OPEN-007 | RAG storage | متن Chunk کجا نگهداری می‌شود؟ SQLite چه داده‌ای نگه می‌دارد؟ |
| OPEN-008 | Graph RAG | آیا Phase A الزام قطعی است؟ مدل و Storage چیست؟ |
| OPEN-009 | Queue schema | جداول Queue فعلی کدام‌اند؟ در فهرست ۱۴ جدول دیده نمی‌شوند. |
| OPEN-010 | Retry | تعداد تلاش، backoff و poison job چیست؟ |
| OPEN-011 | Report output | PDF/Word/HTML/Excel و محل ذخیره چیست؟ |
| OPEN-012 | Report triggers | گزارش دستی، زمان‌بندی‌شده یا هر دو؟ |
| OPEN-013 | Roles | نام و مجوز دقیق هر Role چیست؟ |
| OPEN-014 | Project lifecycle | مقادیر status و approval_status و قواعد انتقال چیست؟ |
| OPEN-015 | Classification | مقادیر classification و اثر آن بر دسترسی چیست؟ |
| OPEN-016 | File policy | حداکثر حجم، تعداد فایل و رفتار PDF رمزدار/خراب چیست؟ |
| OPEN-017 | Retention | نگهداری/حذف اسناد، نسخه‌ها، Chunkها و گزارش‌ها چگونه است؟ |
| OPEN-018 | Backup | RPO/RTO و برنامه Backup/Restore چیست؟ |
| OPEN-019 | Deployment | API/Worker در Windows با IIS یا Windows Service یا روش دیگر اجرا شود؟ |
| OPEN-020 | Performance | معیار عددی زمان Upload، PDF processing و RAG چیست؟ |
| OPEN-021 | Contract scope | ماژول کامل قرارداد در Phase A است یا فاز بعد؟ |
| OPEN-022 | Departments | فهرست اداره‌ها و ساختار سازمانی از کجا می‌آید؟ |
| OPEN-023 | Sample data | داده نمونه غیرمحرمانه دمو چیست؟ |
| OPEN-024 | Access model | مدیر سازمانی به همه پروژه‌ها دسترسی دارد یا فقط تخصیص‌یافته‌ها؟ |

## ۲۱. دستورالعمل الزام‌آور برای Google AI Studio

متن زیر را به‌عنوان Project Instructions / دستور اصلی به Google AI Studio بده:

```text
تو مسئول تحلیل، طراحی و پیاده‌سازی Project 360 / ITProjectCopilot هستی. این سند مرجع الزام‌آور محصول و معماری است.\n\nقواعد غیرقابل مذاکره:\n1) سند را کامل بخوان و تصمیم‌های APPROVED را رعایت کن.\n2) Backend باید ASP.NET Core/.NET 8 و Database باید Microsoft SQL Server باشد.\n3) Python برای پردازش AI و Ollama برای LLM محلی استفاده شود.\n4) Firebase، Supabase، PostgreSQL، Node.js/Express، دیتابیس ابری یا Message Broker جدید اضافه نکن مگر مالک محصول در ADR صریحاً تصویب کند.\n5) در دمو برای سند از Windows local file system استفاده کن؛ MinIO/S3 و Storage Adapter جدید نساز.\n6) پردازش سند با SQL Server durable queue و .NET BackgroundService باشد؛ یک Worker، FIFO و یک سند در لحظه.\n7) گزارش‌سازی Queue و BackgroundService مستقل داشته باشد و Ingestion را مسدود نکند.\n8) Upload API فایل را اعتبارسنجی و ذخیره کند، Job پایدار بسازد و 202 Accepted برگرداند؛ PDF/LLM در HTTP اجرا نشود.\n9) Agent از API فایل ارسال کند؛ در دمو Agent Token/Certificate اختصاصی نساز؛ شبکه به پنج PC تستی محدود است اما اعتبارسنجی سمت سرور اجباری است.\n10) Folder Mapping user-specific و project-specific باشد؛ چند کاربر می‌توانند پوشه‌های مستقل را به یک پروژه وصل کنند.\n11) Safe path، جلوگیری از overwrite، SHA-256 و size verification سمت سرور، cleanup کنترل‌شده و recoverability را حذف نکن.\n12) AI Candidate بدون بازبینی انسانی Approved نشود. گزارش داده SQL را از تحلیل AI تفکیک کند.\n13) در UNKNOWN یا CONFLICT حدس نزن؛ سؤال دقیق بپرس و بخش وابسته را متوقف کن.\n14) بدون مشاهده کد/DB هیچ قابلیت، API، جدول یا نقش پیاده‌سازی‌شده‌ای را ادعا نکن.\n15) قبل از Migration، طرح و اثر بر داده موجود را ارائه کن.\n16) هر تغییر در Git باشد؛ Branch مناسب، Commit معنادار، Build و تست اجباری.\n17) Secret، PDF سازمانی، دیتابیس محلی و artifact حجیم را Commit نکن.\n18) پیش از افزودن dependency یا ابزار جدید، دلیل، گزینه‌ها، هزینه نگهداری و اثر عملیاتی را در ADR ثبت و تأیید بگیر.\n19) در صورت شکست Build/Test، کار Done نیست.\n20) چرخه هر قابلیت: Requirement -> Impact Analysis -> Design -> Approval -> Implementation -> Tests -> Build -> Git Commit -> Documentation.\n\nنحوه شروع:\nA) Repository جدید با نام پیشنهادی ITProjectCopilot ایجاد کن؛ نام و سطح دسترسی را از مالک محصول تأیید بگیر.\nB) پیش از کدنویسی، ساختار Solution و تقسیم Backend/Frontend/Agent/Python را پیشنهاد بده؛ Frontend و ارتباط Python را تا تأیید قطعی نکن.\nC) این سند را در docs/ نگهداری و نسخه Markdown را نیز commit کن.\nD) ADR تصمیمات مصوب را ثبت کن.\nE) ابتدا فقط اسکلت Repo، README، .gitignore، دستورالعمل توسعه و CI پایه را بساز؛ سپس گزارش بده.\nF) توسعه گسترده را بدون تأیید مرحله‌ای آغاز نکن.
```

```text
گزارش پایان هر Task:\nTask ID:\nRequirement:\nFiles changed:\nDatabase migrations/scripts:\nAPI/Contracts changed:\nTests added/updated:\nBuild result:\nTest result:\nSecurity considerations:\nGit branch:\nCommit hash:\nKnown limitations:\nOpen questions:\nNext proposed task:
```

## ۲۲. واژه‌نامه

| اصطلاح | تعریف |
|---|---|
| Agent | برنامه سمت کاربر برای پایش پوشه و ارسال فایل |
| Aggregate | مرز سازگاری و تراکنش در مدل دامنه |
| API Contract | قرارداد ورودی/خروجی و رفتار API |
| BackgroundService | مکانیزم اجرای کارهای پس‌زمینه در .NET |
| Chunk | قطعه متن سند برای بازیابی |
| CI/CD | یکپارچه‌سازی و تحویل/استقرار پیوسته |
| Correlation ID | شناسه ردیابی درخواست در چند جزء |
| Durable Queue | صف پایدار که وضعیت Job را نگه می‌دارد |
| Embedding | بردار عددی بازنمایی معنایی متن |
| Evidence | شاهد/منبع پشتیبان ادعا |
| FIFO | اولین ورودی، اولین پردازش |
| Idempotency | اجرای تکراری بدون اثر تکراری ناخواسته |
| Ingestion | دریافت و ورود داده/سند به خط پردازش |
| Migration | تغییر نسخه‌بندی‌شده ساختار DB |
| Ollama | Runtime اجرای مدل زبانی محلی |
| RAG | تولید پاسخ با اتکا به بازیابی منبع |
| Graph RAG | بازیابی مبتنی بر گراف دانش و تولید پاسخ |
| Retry | تلاش مجدد کنترل‌شده |
| SHA-256 | تابع Hash رمزنگارانه برای یکپارچگی فایل |
| Worker | فرایند اجراکننده Job پس‌زمینه |
| ADR | ثبت تصمیم معماری و دلایل آن |
| As-Is | وضعیت واقعی مشاهده‌شده |
| To-Be | وضعیت هدف |
| RBAC | کنترل دسترسی مبتنی بر نقش |
| Prompt Injection | تلاش ورودی برای دستکاری دستورهای مدل |
| RPO/RTO | حداکثر داده قابل از دست‌رفتن / زمان هدف بازیابی |

## ۲۳. شواهد، محدودیت‌ها و خروجی تکمیلی SQL

| مورد | وضعیت | محدودیت |
|---|---|---|
| SQL Schema | ستون‌ها، PK/FK، Index، Check/Default، Delete rules، Trigger و Identity ارائه شده | شمارش نهایی و CK کامل دوباره استخراج شود |
| Row counts | ۱۴ جدول و ۷۳ رکورد در آخرین خروجی | Snapshot زمانی |
| Stored Procedures | صفر ردیف | فقط در خروجی Query |
| Views | صفر ردیف | فقط در خروجی Query |
| Functions | صفر ردیف | فقط در خروجی Query |
| Source code | در این مرحله در اختیار نیست | API/Worker/UI/Agent/AI قابل تأیید نیست |
| Git repository | برای این پروژه هنوز ایجاد نشده | Repo جدید باید ساخته شود |

```text
-- Reconcile table and column counts\nSELECT COUNT(DISTINCT t.object_id) AS TableCount, COUNT(*) AS ColumnCount\nFROM sys.tables t JOIN sys.columns c ON c.object_id=t.object_id\nWHERE t.is_ms_shipped=0;\n\n-- Full table list\nSELECT s.name AS SchemaName, t.name AS TableName\nFROM sys.tables t JOIN sys.schemas s ON s.schema_id=t.schema_id\nWHERE t.is_ms_shipped=0 ORDER BY s.name,t.name;\n\n-- Full review-gate constraint\nSELECT OBJECT_SCHEMA_NAME(parent_object_id) AS SchemaName,\n       OBJECT_NAME(parent_object_id) AS TableName, name, definition\nFROM sys.check_constraints WHERE name='CK_actions_review_gate';
```

## ۲۴. فهرست تصمیمات معماری

| ADR | عنوان | تصمیم |
|---|---|---|
| ADR-001 | Backend | .NET 8 / ASP.NET Core |
| ADR-002 | Database | Microsoft SQL Server |
| ADR-003 | AI runtime | Ollama محلی |
| ADR-004 | AI processing | Python |
| ADR-005 | Embedding | مدل محلی |
| ADR-006 | Vector PoC | SQLite / sqlite-vec |
| ADR-007 | Document storage | Windows local file system؛ بدون MinIO/S3 |
| ADR-008 | Document processing | SQL durable queue + BackgroundService؛ Worker واحد و FIFO |
| ADR-009 | Report isolation | Queue و BackgroundService مستقل |
| ADR-010 | Message Broker | در نسخه فعلی اضافه نشود |
| ADR-011 | Agent authentication | بدون Token/Certificate اختصاصی در دمو؛ شبکه محدود + validation |
| ADR-012 | Upload | ذخیره فایل و Job، سپس 202 Accepted |
| ADR-013 | Reports | ترکیب داده سیستم و تحلیل AI؛ گزینه B |
| ADR-014 | Folder mapping | User-specific و project-specific |
| ADR-015 | File integrity | Safe paths، عدم overwrite، SHA-256/size، cleanup و recovery |

برای هر ADR فایل جدا شامل Context، Decision، Consequences، Alternatives و Status در Repository ایجاد شود. تصمیم‌های فوق بدون تأیید مالک محصول supersede نشوند.

## ۲۵. Definition of Done و جمع‌بندی

- نیازمندی با شناسه و معیار تست ثبت شده باشد.
- اثر تغییر بر Domain، Database، API، Security، UI و Operations تحلیل شده باشد.
- تصمیم‌های باز قبل از کدنویسی حل شده باشند.
- کد و Migration در Git ثبت شده باشند.
- تست‌های متناسب اجرا شده باشند.
- Build موفق باشد و نتیجه واقعی گزارش شود.
- API، DB، Runbook و ADR به‌روز باشند.
- Secret و داده سازمانی واقعی وارد Git نشده باشد.
- Branch و Commit hash اعلام شده باشد.
- محدودیت‌ها و سؤالات باز شفاف اعلام شده باشند.

این سند Baseline جامع برای آغاز Project 360 است. گام اول Google AI Studio باید ایجاد Repository جدید، ثبت سند، آماده‌سازی ساختار مستندات و Git، تهیه ADRها و ارائه طرح Solution برای تأیید باشد؛ نه تولید یکباره کل محصول. سادگی عملی، حفظ تصمیمات مصوب، امنیت داده، بازیابی و تکمیل جریان End-to-End معیار اصلی هستند.

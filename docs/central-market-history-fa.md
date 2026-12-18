# دادهٔ تاریخی مشترک Inguardy

پس از تأیید انتشار، طلا و بیت‌کوین در ۱۳ دسامبر ۲۰۲۶ روی سایت فعال شدند. [گزارش انتشار و آزمون روی سایت](market-history-production-2026-12-13-fa.md) وضعیت عملیاتی و محدودیت‌ها را شرح می‌دهد. ادامهٔ این سند گزارش مرحلهٔ محلی روی Windows و PostgreSQL جداگانه پیش از انتشار است.

## نتیجهٔ قابل بازتولید

دو کاربر آزمایشی با اشتراک دارای aiAnalysis و بدون TradingAccount، اتصال متاتریدر، CSV یا کلید شخصی، به صفحهٔ /dashboard/backtest/ai رفتند. کاربر اول طلا و بیت‌کوین و کاربر دوم جفت‌ارزها را اجرا کرد. در Chrome با Playwright، منبع پیش‌فرض، انتخاب نماد، درخواست استخراج فارسی، وضعیت داده، قفل دکمه تا تأیید قوانین، ثبت کار، ذخیرهٔ گزارش، نمایش نتایج و حرکت روی چارت معامله بررسی شد. عرض ۳۹۰ پیکسل در آزمون نتایج سرریز افقی نداشت. احراز هویت با نشست امضاشدهٔ آزمایشی انجام شد. مسیر ایجاد حساب از صفحهٔ ثبت‌نام و تحویل ایمیل موضوع آزمون نبود.

**بازه‌ها تاریخی‌اند.** هیچ‌کدام نتیجهٔ سه ماه منتهی به امروز نیستند. برای طلا آخرین تاریخ آرشیو نصب‌شده ۳۰ سپتامبر بود. در ۱۳ سپتامبر ساعت ۲۲ UTC کندل M5 مطابق تقویم وجود ندارد و اولین دقیقهٔ ثبت‌شده ۲۲:۰۵ است. این فاصله به‌عنوان تعطیلی اعلام نشد. نمونهٔ سه‌ماههٔ پیوسته با تاریخ صریح در انتخابگر تعریف شده است. برای EURUSD سه ماه پیوسته و برای BTCUSD و GBPUSD نمونه‌های کوتاه‌تر انتخاب شدند. بازهٔ ۳۰روزهٔ آخر BTCUSD چند شکاف دارد.

|نماد و دورهٔ UTC شامل دو سر|کندل آزمون + آماده‌سازی|معامله / برد|نرخ برد|خالص USD|حداکثر افت USD / درصد|
|---|---:|---:|---:|---:|---:|
|XAUUSD، 2026-06-13 تا 2026-09-12|17814 + 935|140 / 49|35%|+110.60|461.41 / 4.45%|
|EURUSD، 2025-06-01 تا 2025-08-31|18756 + 683|108 / 32|29.63%|−272.90|418.90 / 4.17%|
|GBPUSD، 2026-04-28 تا 2026-05-27|6336 + 431|30 / 10|33.33%|−73.50|183.30 / 1.82%|
|BTCUSD، 2026-09-19 تا 2026-09-25|2016 + 1007|20 / 8|40%|+18.00|88.92 / 0.89%|

سهام حساب با قیمت بسته‌شدن کندل ارزش‌گذاری شد. برای بازه‌های اجراشده، شکاف مورد انتظارِ بدون داده صفر بود. اسکریپت مستقل scripts/audit-market-history.ts روی کندل‌های ذخیره‌شده، بدون استفاده از تابع معامله‌گر موتور، EMA، کراس، ساعت، ورود بعدی، اندازه، قیمت‌های حد، پیمایش تا خروج، هزینه و خالص **هر ۲۹۸ معامله** را تطبیق داد. این کنترل از همان قیمت‌های منبع استفاده می‌کند و مقایسه با فید دیگری نیست. ساعت ثابت در این اسکریپت فقط برای نمونه‌های داخل BST و EDT معتبر است. گزارش کامل main و هش داده در شاخهٔ repeat برای هر چهار آزمون یکسان و تغییر شمارندهٔ اعتبار صفر بود. در طلا ۵ برخورد دوگانه با M1 رفع ابهام شد و ۲ برخورد با قاعدهٔ Stop First باقی ماند. در سه آزمون دیگر ابهام باقی‌مانده صفر بود. نتایج شبیه‌سازی با هزینهٔ تخمینی‌اند و سود معاملات زنده را پیش‌بینی نمی‌کنند.

همهٔ اجراها با ۱۰٬۰۰۰ USD، M5، تقاطع صعودی EMA 9 و 21 پس از بسته‌شدن، خرید در بازشدن بعدی، یک موقعیت ۰٫۱ لات، ورود ۰۸ تا ۱۶ Europe/London و نگهداری پس از سشن انجام شدند. برای جفت‌ارزها و BTC فاصله‌ها و مدل هزینه را جهت آزمون انتخاب کردم. قیمت‌های Sepaul از نوع Bid هستند و برای نمونهٔ FX، Bid فرض شبیه‌سازی است.

|نماد|حد ضرر / هدف به واحد قیمت|اندازه قرارداد / تیک|اسپرد / لغزش به تیک|کمیسیون هر سمت و هر لات USD|سواپ خرید / فروش به‌ازای لات USD|
|---|---|---|---|---|---|
|طلا|3 / 6|100 / 0.001|20 / 1|3.5|−20 / −5|
|EUR و GBP|0.0015 / 0.0030|100000 / 0.00001|12 / 1|3.5|−5 / −3|
|بیت‌کوین CFD|150 / 300|1 / 0.01|1000 / 100|10|−15 / −15|

حداقل و گام حجم ۰٫۰۱ و حداکثر ۱۰۰ لات فرض شد. سواپ در روزهای کاری ۱۷ نیویورک، سه‌برابر چهارشنبه، یک سناریوی قابل تغییر است. کنترل مارجین در نمونه‌ها غیرفعال بود. دادهٔ Ask و اسپرد تاریخی برای این اجراها استفاده نشد. مبنای Ask با اسپرد ثابت و لغزش جهت‌دار ساخته شد. برای ارز مظنه متفاوت، نرخ تبدیل صریح ثابت لازم است. tick value به‌ازای لات از قرارداد و تیک محاسبه می‌شود. تنظیمات و نسخهٔ پروفایل، هش داده و نسخهٔ موتور در هر اجرا ثبت می‌شوند.

## ممیزی و معماری

قبل از تغییر، هستهٔ قطعی، اعتبارسنجی قواعد، OpenAI برای استخراج و تحلیل، جریان بازبینی و تکرار، APIهای /api/backtest/ai و /api/backtest/ai/[id] و صف AiBacktestJob وجود داشتند. نوع منبع فقط mt5 یا csv بود. برای اولی بررسی مالکیت اتصال، مشخصات و دریافت کندل از پل MT5 لازم بود و برای دومی فایل و مشخصات. بدون فایل، نبود حساب به مانع اجرا تبدیل می‌شد. وابستگی به موتور محاسبه مربوط نبود.

در /api/backtest/candles و sessions تاریخچهٔ Replay، ReplayBrokerCandle و ReplayReferenceCandle و در AI کش مالک‌محور AiHistoryChunk وجود داشت. market-data-service.ts، provider-transport.ts و /api/admin/market-intelligence از quote و time_series و api_usage، قفل تراکنشی، سهمیه، تشخیص خطا و کش استفاده می‌کردند. قابلیت‌های LMAX Demo، فیدهای بروکر، ورود فایل شخصی و مسیرهای قبلی حفظ شدند. در محیط محلی از متغیرهای TWELVE فقط کلید سرور یافت شد. تنظیمات واقعی سرور زنده بررسی نشد.

اکنون قرارداد HistoricalProvider و MarketDataService مسیر عمومی مجاز و دو خوانندهٔ خصوصی مبتنی بر مالک را جدا می‌کنند. متدهای پشتیبانی‌نشده اختیاری‌اند. سطح خصوصی فهرست عمومی، آخرین قیمت یا پوشش ساختگی نمی‌سازد. فیدهای داخلی از جدول مشترک Replay خوانده می‌شوند. شمش طلا یا BTC نقدی به جای CFD عرضه نمی‌شود. هیچ نگاشت مصنوعی، کندل درون‌یابی‌شده، پر کردن با قیمت قبلی یا تولید دادهٔ ریز از کندل درشت در این مسیر وجود ندارد. منطق ورود، سیگنال، هزینه، تایم‌فریم بالاتر و مدیریت معامله متعلق به موتور قطعی قبلی است. احراز نسخه، مجوز و محدودیت در صف و Worker تکرار می‌شود.

- در آرشیو، M1 و M5 مبنا هستند. M15، M30 و H1 از مجموعهٔ کامل بازه‌های باز بازار با اولین Open، آخرین Close، بیشینه، کمینه و جمع حجم موجود محاسبه می‌شوند. حجم Sepaul تعداد تیک است. زمان UTC و ساعت محلی با IANA تفکیک شده‌اند. تقویم Sepaul طلا ۱۸ تا ۱۷ نیویورک، شروع یکشنبه تا پنج‌شنبه، با وقفهٔ روزانه و استثناهای زودبسته‌شدن مشاهده‌شدهٔ ۱۹ ژوئن، ۳ ژوئیه و ۷ سپتامبر ۲۰۲۶ است. این تقویم تخمینی و مخصوص همین فید است. مقدار ۰۹:۳۰ تا ۱۶ به طلا تحمیل نمی‌شود. فارکس از یکشنبه تا جمعه ساعت ۱۷ نیویورک و BTC با تقویم ۲۴×۷ بررسی می‌شوند. فاصله‌های توضیح‌نداده‌شده باعث رد داده می‌شوند.
- در فید آنلاین، پنجره‌های نیمه‌باز حداکثر ۵۰۰۰ اسلات، زمان UTC، ترتیب صعودی، قفل PostgreSQL در سطح نماد و تایم‌فریم، خواندن دوباره پس از قفل، درخواست شکاف‌ها، upsert دسته‌ای، انقضا، نسخه و retry با فاصلهٔ افزایشی استفاده می‌شوند. اعتبار از transport مشترک رزرو می‌شود. با سقف یا قطع سرویس خروجی ناقص تحویل نمی‌شود. در صورت نداشتن مجوز اشتراک ماندگار، کش فقط در محدودهٔ TTL مجاز استفاده می‌شود. در حالت بدون ذخیره، اشتراک درون‌پردازشی فقط حین درخواست است و تضمین تک‌دریافت میان فرایندها مستلزم کش مشترک مجاز است.
- جدول HistoricalCandle قیمت Decimal(30,12)، ستون‌های nullable حجم، tickVolume، spread، bid، ask، مبنا، تکمیل، منبع، نسخه و انقضا دارد. کلید یکتا و ایندکس جست‌وجو روی providerId، instrumentId، timeframe، timestamp و ایندکس مجزای expiresAt است. HistoricalDataCoverage نتیجهٔ آخرین بررسی هر بازه و MarketDataSyncJob وضعیت، اولویت، تلاش، مهلت و خطا را نگه می‌دارند. تنظیمات و بودجه در MarketIntelligenceConfig موجودند. migration افزایشی 20261213220000_shared_market_history شامل سه CREATE TABLE و ایندکس‌هاست.
- Worker فعلی کارهای کاربر را پیش از همگام‌سازی می‌گیرد. بارگیری آنلاین مدیر، به‌روزرسانی، ترمیم و بررسی در صف هستند. SKIP LOCKED، تمدید lease، لغو، تلاش دوباره و ادامهٔ کار از روی صفحات ذخیره‌شده استفاده می‌شوند. sync خودکار در ابتدا خاموش است. Redis یا cron و سرویس خارجی جدید اضافه نشد. حذف کش منقضی وابسته به Worker است و خواندن دادهٔ منقضی بلافاصله مسدود می‌شود.
- /admin/market-intelligence بخش Market Data Management را دارد. provider، مجوز، تاریخچه، حجم فیزیکی دو جدول، پروفایل و سشن JSON، فعال‌سازی تایم‌فریم، jobها و محدودیت‌های افزودهٔ هر planId از /api/admin/market-history با requireAdmin کنترل می‌شوند. مقدار خالی پلن یعنی رفتار قبلی. سقف پیشین ۲۰ اجرا در ۲۴ ساعت و ۳ کار هم‌زمان تا تنظیم صریح برقرار است. سهمیهٔ اصلی AI هم حفظ می‌شود. سقف ایمنی منبع عمومی ۲۹٬۰۰۰ اسلات و با آماده‌سازی ۳۲٬۰۰۰ است. سقف خصوصی ۲۴٬۰۰۰ قبلی حفظ شد. advanced کنترل validation و out-of-sample است.
- مسیر مستقل /dashboard/backtest/history با /api/backtest/history صرفاً کندل‌های بسته تا زمان مرور را می‌فرستد و در هر گام یک کندل جدید نشان می‌دهد. swing، FVG، order block، sweep، سقف و کف روز قبلی و سشن با توابع موجود و OHLC محاسبه می‌شوند. این بخش عمق بازار، جریان واقعی سفارش یا دادهٔ تیک نیست. مسیر قبلی ثبت معاملات Replay با حساب همچنان جداست. Market Intelligence امکان خواندن کش منطبق و مجاز Twelve برای بازه‌های دقیق و بودجهٔ مشترک دارد. گزارش و تحلیل نتیجهٔ AI دادهٔ اجرای ذخیره‌شده را به کار می‌برند.

## مجوز، نماد و مصرف

- آرشیو مرجع از [Sepaul Research، نسخهٔ 8a133f5](https://github.com/sepaulresearch/market-datasets/tree/8a133f5bf704babc4633ed76afb4e9a85aa184ae) است. © 2026 Sepaul Research. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) با الزام ذکر منبع، لینک مجوز و بیان تغییرات. زیرمجموعهٔ UTC انتخاب و کندل‌ها در برخی تایم‌فریم‌ها تجمیع شده‌اند. واردکننده فقط zip با SHA-256 مطابق نسخهٔ ثابت را می‌پذیرد. برای این آرشیو مجوزهای اعلام‌شدهٔ ناشر و قابلیت نمایش با انتساب در نظر گرفته شد. خروجی خام به‌طور پیش‌فرض بسته است. جدول موجود Replay با ۱۴۴٬۷۷۲ ردیف XAUUSD در M1 و M5 از اول ژوئن تا پایان سپتامبر و ۹۷٬۸۸۷ ردیف BTCUSD در M1 از ۲۰ ژوئیه تا ۲۵ سپتامبر در پایگاه جداگانه پر شد.
- جفت‌ارزهای آزمون از [Yllvar، نسخهٔ 4e69488](https://huggingface.co/datasets/Yllvar/fx-historical-data/tree/4e694887c7f63d7e2c15a66aeebc4f45450cb381)، دادهٔ ForexSB / Dukascopy، تحت CC BY 4.0 اعلامی ناشر، با انتخاب زیرمجموعه و یکسان‌سازی UTC بودند. ۲۱٬۳۱۲ و ۸٬۱۰۰ ردیف M5 وارد نمونه شد. برای تأیید زنجیرهٔ حقوق بالادستی مدرک مستقلی نیافتم. fxArchive پیش‌فرض بسته است. ابزار واردسازی آن فقط روی پایگاه آزمایشی محلی کار می‌کند. فعال‌سازی در این آزمون به معنی تأیید حقوق بهره‌برداری عمومی نیست.
- [مستندات Twelve Data](https://twelvedata.com/docs) و [راهنمای تاریخچه](https://support.twelvedata.com/en/articles/5214728-getting-historical-data) بررسی شد. time_series با symbol، interval، start_date، end_date، timezone=UTC، order=asc، outputsize تا ۵۰۰۰ و Authorization سمت سرور استفاده می‌شود. آزمون زندهٔ کوتاه دو کندل فقط موجود بودن داده در ۲۲ سپتامبر ۲۰۲۶ ساعت ۱۰ تا ۱۰:۰۵ UTC را بررسی کرد. محتوای قیمت تشخیصی وارد پایگاه مشترک نشد.
- پاسخ api_usage روی کلید محلی Basic، سقف ۸ در دقیقه و ۸۰۰ در روز، مصرف نهایی ۱۹ از ۸۰۰ را نشان داد. ۱۷ بررسی time_series و دو api_usage. سقف محافظه‌کارانهٔ قبلی برنامه ۶ و ۶۵۰ است که با تنظیم بودجهٔ مدیر یا متغیر محیطی قابل تغییر است. محدودیت واقعی ارائه‌دهنده جداگانه لحاظ می‌شود. چهار استخراج واقعی فارسی با مدل تنظیم‌شده در محیط آزمایش در مجموع ۱۰٬۸۶۴ توکن ورودی و ۱٬۸۶۴ خروجی در usage داشتند. برآورد دلاری ثبت نشده است.
- [شرایط رسمی Twelve Data](https://twelvedata.com/terms) استفادهٔ تجاری سطح رایگان را منع می‌کند و نمایش خارجی و بازتوزیع نیازمند اجازهٔ صریح‌اند. صرف وجود کلید یا پاسخ موفق مجوز محصول محسوب نمی‌شود. قبل از استفادهٔ تجاری، سند، دامنهٔ کاربرد، ذخیره، مدت، تحلیل، نمایش و توزیع باید کنترل شوند. پس از تأیید، TWELVE_DATA_LICENSE_REFERENCE و TWELVE_DATA_LICENSED_USES شامل backtesting به همراه کلید در محیط خصوصی وب و Worker تنظیم شود. وضعیت پلن باید از طریق بررسی اتصال به‌روز شود و مجوزهای تأییدشده و پروفایل معتبر در پنل فعال شوند. هیچ کلید شخصی از کاربر درخواست نمی‌شود. رمز یا توکن در این سند وجود ندارد.

|گروه|نتیجهٔ بررسی M5 روی Twelve Data|وضعیت کاربرد در برنامه|
|---|---|---|
|EURUSD، GBPUSD، USDJPY، USDCHF، AUDUSD، USDCAD، NZDUSD، EURJPY، GBPJPY، EURGBP|دو ردیف برای هر نماد|نگاشت صریح به جفت با /، دادهٔ ۲۴×۵ تخمینی، نیاز به قرارداد و تقویم تأییدشده؛ دو نمونهٔ FX بالا فقط محلی|
|XAUUSD|دو ردیف|منبع مستقل قابل انتخاب در صورت نصب آرشیو CFD، مجوز و دسترسی پلن|
|XAGUSD|subscription|غیرفعال|
|BTCUSD، ETHUSD، SOLUSD، XRPUSD، BNBUSD|دو ردیف برای هر نماد|چرخهٔ ۲۴×۷ با کنترل شکاف، نمونهٔ مستقل BTC از CFD است|
|NAS100، US30، US500، GER40، UK100، USOIL، UKOIL|نوع دقیق و حق دسترسی تأیید نشد|غیرفعال، هیچ شاخص، فیوچرز یا CFD جایگزین نشد|

سرویس جدید تایم‌فریم‌های M1، M5، M15، M30 و H1 را با توجه به فید و فعال‌سازی پشتیبانی می‌کند. آزمون کامل کاربر روی M5 انجام شد. M1 نقش تکمیلی در رفع ابهام داشت. H4، D1 و W1 برای منبع عمومی جدید فعال نیستند. پشتیبانی قبلی مسیرهای خصوصی تغییر نکرد. طول نهایی بازه تابع اسلات، تاریخچهٔ نصب‌شده، دورهٔ آماده‌سازی، تعطیلی‌ها و محدودیت پلن است. اعتبارسنجی کندل، بازه، سشن، شکاف، ترتیب، زمان UTC، پرش غیرعادی و warm-up در Worker تعیین‌کننده است. پیش‌بررسی، کامل بودن دادهٔ warm-up هر استراتژی را تضمین نمی‌کند. آستانهٔ رد پرش، ۳۵٪ برای BTC و ۱۵٪ برای سایر موارد، یک کنترل احتیاطی است.

## فایل‌های مرتبط با این درخواست

پوشهٔ کاری پیش از شروع تغییرات دیگری داشت. فهرست زیر برای مرور محدوده است. در نسخهٔ انتشار، بخش‌های مرتبط هر فایل را روی مبنای سرور منتقل کنید.

- مدل‌ها و مهاجرت در prisma/schema.prisma و prisma/migrations/20261213220000_shared_market_history/migration.sql
- کتابخانه‌ها در src/lib/market-history.ts، market-calendar.ts و src/lib/ai-backtest/{rules,features}.ts
- سرور در src/server/market/{central,policy,archive-ranges,history-service,history-quality,shared-series,sync,market-data-service,history.test}.ts
- صف و ارتباط در src/server/ai-backtest/{history,jobs}.ts، src/workers/ai-backtest-worker.ts و src/server/market-intelligence/{provider,provider-transport}.ts
- API در src/app/api/backtest/{ai,candles,history,sessions}/route.ts و src/app/api/admin/market-history/route.ts
- صفحات و رابط در src/app/dashboard/backtest/{ai,history}/page.tsx، src/components/backtest/ai/{AiBacktestWorkspace,AiBacktestGuide,DataSettings,BacktestResult}.tsx، src/components/backtest/BacktestReplayWorkspace.tsx و src/components/market-intelligence/{HistoryAdmin,MarketAdmin,LiquidityRadar}.tsx
- ابزارها در scripts/import-sepaul.py، scripts/import-fx-sample.py، scripts/audit-market-history.ts، scripts/test-market-history.ts و scripts/test-market-browser.cjs

## اعتبارسنجی و موارد باز

- روی build نهایی، هر چهار گزارش از طریق فرم و تأیید مجدد همان قواعد بازیابی شدند. در هر چهار مورد منحنی بین equity و drawdown جابه‌جا شد و چارت معامله و مرور یک‌گام کار کرد. برای آزمون مستقل از بازیابی درخواست قبلی، یک کار جدید طلا با validation غیرفعال و همان ورودی‌های مالی اجرا شد. Worker دوباره داده را خواند، ۱۴۰ معامله و همان خروجی کامل و هش 7194419b5b0b558e9657a7c15744ee2c7068bc986ed3486e0714a4d9e6aff9b1 را تولید کرد. پس از آزمون، سه نشست آزمایشی مرورگر منقضی و نمونه‌های موقت وب، Worker و PostgreSQL متوقف شدند.
- TypeScript و ESLint موفق شدند. هشدارهای قدیمی مخزن، اخطار چند lockfile در Windows و اخطار next lint وجود دارند. ۱۲۲ تست npm test و ۳۰ تست متمرکز AI، تاریخچه و سهمیه موفق شدند. build بهینه در کپی ایزوله با همان کد و وابستگی‌ها و outputFileTracingRoot محدود به ریشهٔ کپی اجرا شد. در پروژه typecheck و lint از build جدا هستند.
- در PostgreSQL واقعی لوکال، ۱۰۰ فراخوانی هم‌زمان در یک فرایند روی ورودی شمارش‌پذیر با قیمت‌های واقعی آرشیو، ۱ دریافت، اجرای گرم ۰ دریافت و انقضای یک ردیف تنها ۱ دریافت تک‌کندلی داشت. قطع مصنوعی transport بدون تولید نتیجه شکست خورد. این آزمون فشار روی API خارجی یا ۱۰۰ فرایند مستقل نبود. صف اعتبارسنجی تکراری، بازیابی lease قطع‌شده با دو مصرف‌کننده، مجوز ادمین، ۴۰۱ و ۴۰۳، منع خواندن گزارش دیگران، برگشت از قطع، کش خصوصی بروکر، CSV، لغو، retry و شاخهٔ مقایسه بررسی شدند. آزمون اتصال خصوصی از پل آزمایشی استفاده کرد. برای نتایج مالی هیچ دادهٔ آزمایشی ساخته نشد.
- Prisma validate و migrate deploy در پایگاه ایزوله موفق و migrate status هر ۷۰ مهاجرت را جاری اعلام کرد. migrate diff --exit-code کد ۲ داد. اختلاف‌ها خارج از سه جدول جدید هستند. کلیدهای خارجی DailyJournal، Playbook، PlaybookStrategy، PropFirmChallenge، Tag، Trade، TradeJournalMetadata، TradeScreenshot، TradingAccount و VoiceMemo، ایندکس‌های TradingAccount و TradeLockerConnection و پیش‌فرض Mt5PendingScreenshot.updatedAt باید جداگانه بررسی شوند. هیچ اصلاح خودکار و هیچ reset انجام نشد.
- مجوز و فید جاری برای سه ماه اخیر، آزمون حجیم آنلاین و زمان‌بندی با قرارداد پولی، تعطیلی‌های کامل هر بازار، شاخص و نفت، نمایش زندهٔ روی سرور، مسیرهای کامل Strategy Coach و ادغام تمام مصرف‌کننده‌های قبلی در یک لایه هنوز تأیید نشده‌اند. کنترل مجوز جدید جای کنترل‌های جداگانهٔ فیدهای زندهٔ موجود را نمی‌گیرد. برنامهٔ همگام‌سازی فقط برای Twelve است. آرشیوهای ثابت با بستهٔ معتبر به‌روز می‌شوند. مقادیر پیش‌فرض هزینهٔ نمادهای غیرفعال فقط الگوی شبیه‌سازی هستند. پیش از فعال‌سازی باید تأیید شوند. برای نتیجه‌های بدون حق ذخیرهٔ دائمی یا نمایش، snapshot کندلی حذف می‌شود و چارت و خروجی محدود می‌شوند. تکرار بدون snapshot به دسترسی مجدد به همان نسخهٔ داده وابسته است.

## رویهٔ آزمون و انتشار پس از تأیید

مبنای عملیاتی مطابق docs/nowpayments-production-2026-12-13-fa.md و docs/ai-backtest-v2-fa.md، Ubuntu، PostgreSQL، nginx و systemd است. دستورها اجرا نشده‌اند. ابتدا کد مبنا و وابستگی‌های AI Backtest v2 را در نسخهٔ خصوصی بررسی کنید. از کپی کامل پوشهٔ توسعه، .runtime، .env یا schema دارای تغییرات نامرتبط خودداری کنید. در محیط خصوصی، DATABASE_URL و DIRECT_URL باید هر دو به همان پایگاه آزمایشی اشاره کنند. پیش از Production از پایگاه و فایل‌های فعلی پشتیبان قابل بازیابی بگیرید و از اتمام کارهای در حال اجرا مطمئن شوید. دسترسی نقش وب و Worker به جداول و مجوز نوشتن build را بررسی کنید.

```bash
cd /opt/tradivix/app
node --version
npm ci --include=dev
npm run db:generate
npx prisma validate
npx prisma migrate status
npm run typecheck
npm run lint
npm test
node --import tsx --test src/server/market/history.test.ts src/server/market-intelligence/chart-feed.test.ts src/server/ai-backtest/ai-backtest.test.ts
```

فقط وقتی همهٔ migrationهای در انتظار در محدودهٔ تأییدشده هستند ادامه دهید. deploy همهٔ موارد در انتظار را اجرا می‌کند. اگر 20261213183000_ai_history_chunks یا پایهٔ AI نصب نیست، آن وابستگی را جداگانه مرور و در انتشار خصوصی تست کنید. اختلاف‌های قبلی diff را با مبنای سرور مقایسه کنید. نمونهٔ آزمون بعد از مهاجرت در محیط مجزا باید شامل کاربر بدون حساب، پلان واجد AI و آرشیو باشد. اسکریپت تست هم‌زمانی رکورد آزمایشی می‌سازد و فقط برای پایگاه تست محلی است.

```bash
npm run db:deploy
npm run db:generate
export NEXT_BUILD_DIR=".next-market-$(date -u +%Y%m%d%H%M%S)"
npm run build
```

در صورت تأیید حقوق منبع و نیاز به نصب آرشیو ثابت، بسته‌های SHA-256 کنترل‌شده از نسخهٔ ثابت ناشر استفاده شوند. نام دیتابیس را در محیط سرویس تنظیم کنید و از .pgpass خصوصی یا احراز هویت سیستم‌عامل استفاده کنید. واردکننده به psql و Python 3 وابسته است، رکوردهای موجود را بازنویسی نمی‌کند و برای جفت‌ارزها در Production استفاده نمی‌شود.

```bash
: "${PGDATABASE:?Set the reviewed database name}"
base=https://raw.githubusercontent.com/sepaulresearch/market-datasets/8a133f5bf704babc4633ed76afb4e9a85aa184ae/data
archive="$(mktemp -d)"
curl -fLsS "$base/xauusd/xauusd_raw_spread_multitf.zip" -o "$archive/gold.zip"
curl -fLsS "$base/btcusd/btcusd_raw_spread_m1.zip" -o "$archive/btc.zip"
python3 scripts/import-sepaul.py XAUUSD "$archive/gold.zip"
python3 scripts/import-sepaul.py BTCUSD "$archive/btc.zip"
```

آزمون‌های تکمیلی فقط در پایگاه محلی دارای _test_ در نام آن انجام شوند. ابتدا تست صف را بدون Worker خارجی اجرا کنید. متغیرهای محیطی غیرحساس و محرمانهٔ لازم در فایل محیطی خصوصی قرار بگیرند. روی نمونهٔ آزمون، سرور محلی با پورت ۳۳۳۸ و Worker را در فرایندهای جداگانه اجرا کنید. برای اجرای مرورگری، Chrome و playwright-core و کوکی نشست امضاشدهٔ کاربر آزمایشی در LOCAL_MARKET_TEST_SESSION لازم است. کوکی یا کلید را چاپ نکنید. این تست در صورت نبود استخراج قبلی، فراخوانی واقعی AI دارد. RUN_ID شناسهٔ خروجی مرحلهٔ run است. برای بازتولید FX روی تست، دو فایل EURUSD/EURUSD_M5.parquet و GBPUSD/GBPUSD_M5.parquet از نسخهٔ لینک‌شده در بالا با نام‌های EURUSD.parquet و GBPUSD.parquet در یک پوشه قرار می‌گیرند. ابزار scripts/import-fx-sample.py مسیر آن پوشه را می‌گیرد، به duckdb پایتون نیاز دارد و هش را کنترل می‌کند. فعال‌سازی fxArchive و M5 باید در تنظیمات همان نمونه با مجوز مربوط انجام شود.

```bash
node --env-file=.env --import tsx scripts/test-ai-backtest-integration.ts
node --env-file=.env --import tsx scripts/test-market-history.ts
# Local preview, separate terminals
npm run start -- -H 127.0.0.1 -p 3338
node --env-file=.env --import tsx src/workers/ai-backtest-worker.ts
node scripts/test-market-browser.cjs XAUUSD
node --env-file=.env --import tsx scripts/audit-market-history.ts "$RUN_ID"
```

در پنجرهٔ انتشار تأییدشده، نسخهٔ کد و override قبلی و مقدار NEXT_BUILD_DIR برای rollback ثبت شوند. برای پشتیبان‌گیری با کاربری که دسترسی پایگاه و مسیر خصوصی دارد، نام و میزبان PG و مقصد امن را پیش‌تر تنظیم کنید. دستورات مربوط به migration و build بالا را ابتدا برای نسخهٔ آزمایشی و هنگام انتشار برای مبنای تأییدشدهٔ مقصد اجرا کنید. اگر واحد پردازشگر موجود است پیش از تغییر کد مشترک آن را متوقف کنید. نصب واحد فقط برای میزبان فاقد آن است. کلید OpenAI طبق تنظیم واحد از /etc/inguardy/openai.env و تنظیمات مشترک وب و Worker از محیط خصوصی خوانده می‌شوند. در override سرویس وب مقدار Environment=NEXT_BUILD_DIR=... را مطابق نام پوشهٔ جدید تنظیم کنید. nginx و Caddy نیاز به تغییر مسیر ندارند.

```bash
umask 077
: "${PGDATABASE:?Check production destination}"
: "${BACKUP_DIR:?Set private backup directory}"
pg_dump -Fc -f "$BACKUP_DIR/before-market.dump" "$PGDATABASE"
pg_restore -l "$BACKUP_DIR/before-market.dump" > "$BACKUP_DIR/before-market.list"
sudo systemctl status inguardy-app --no-pager
if systemctl is-active --quiet inguardy-ai-backtest; then sudo systemctl stop inguardy-ai-backtest; fi
# Apply only the reviewed source delta, dependencies, migrations and versioned build above.
if ! systemctl cat inguardy-ai-backtest >/dev/null 2>&1; then
  sudo install -m 0644 ops/systemd/inguardy-ai-backtest.service /etc/systemd/system/inguardy-ai-backtest.service
fi
sudo systemctl edit inguardy-app
sudo systemctl daemon-reload
sudo systemctl restart inguardy-app
sudo systemctl enable --now inguardy-ai-backtest
sudo systemctl is-active inguardy-app inguardy-ai-backtest
sudo journalctl -u inguardy-ai-backtest -n 30 --no-pager
curl -sS -o /dev/null -w '%{http_code}\n' https://inguardy.com/dashboard/backtest/ai
curl -sS -o /dev/null -w '%{http_code}\n' https://inguardy.com/api/backtest/history
curl -sS -o /dev/null -w '%{http_code}\n' https://inguardy.com/api/admin/market-history
```

در محیطی که از قبل با PM2 اداره می‌شود، معادل Worker زیر است. همان Worker را هم‌زمان زیر هر دو مدیر فرایند بالا نیاورید. پارامترهای خصوصی باید در محیط مجاز Worker حاضر باشند. این روش روی سرور پروژه آزمایش نشده است.

```bash
cd /opt/tradivix/app
NODE_ENV=production pm2 start src/workers/ai-backtest-worker.ts --name inguardy-ai-backtest --interpreter "$(command -v node)" --node-args="--env-file=.env --import tsx" --instances 1
pm2 status inguardy-ai-backtest
pm2 logs inguardy-ai-backtest --lines 30 --nostream
```

برای پذیرش نهایی، بازگرداندن پشتیبان به دیتابیس جداگانه، کنترل ریدایرکت مهمان، ۴۰۱ API، ۴۰۳ مدیر برای کاربر عادی، اعتبار منبع، باز شدن گزارش بدون حساب و آزمایش تغییر تایم‌فریم را انجام دهید. در بازگشت، Worker جدید متوقف، کد و Prisma Client و override قبلی برگردانده و سرویس‌های قبلی دوباره راه‌اندازی شوند. جدول‌ها و گزارش‌ها حفظ شوند.

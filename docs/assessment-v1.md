# Assessment v1 — نقشه ۱۵ دسامبر ۲۰۲۶
شاخه main، تغییرات محلی گسترده در Prisma، پرداخت، آکادمی، صفحات و فایل‌های جدید از قبل موجود است. مبنای کار محتوای فعلی پوشه است. از git reset یا بسته‌بندی کل diff استفاده نشود. AGENTS.md و docs/academy-publication.md و placement-bank.md برای انتشار بعدی هستند. فعلاً فقط تست محلی.

## مسیرها و تصمیم‌ها
- Next 15 App Router، Prisma 6/PostgreSQL، Better Auth. /pricing و /premium در حالت Whop از src/components/subscription/Billing.tsx استفاده می‌کنند. CTA قدیمی /dashboard/academy?test=1 و /dashboard/academy است. premium فقط days را منتقل می‌کند و /api/billing/checkout از slug و key استفاده می‌کند. /api/billing و src/server/payments/whop/catalog.ts اعتبار و قیمت را از Plan می‌خوانند. personalSandbox مسیر مستقلی دارد. پیشنهاد ارتقای Coach طبق API فعلاً غیرفعال است.
- /login/login-form و (auth)/sign-up با getSafeRedirectPath. middleware و dashboard/layout دسترسی اشتراکی را اعمال می‌کنند. استثنای /dashboard/academy و managed نیازمند بررسی مجوز داخلی است. آزمون در /assessment با احراز هویت مستقل. Dashboard و dashboard/home از FirstDashboardVisit به accounts/new و از LearningWidget به LearningPath می‌رسند. پیشنهاد اختیاری جایگزین ثبت‌نام نیست.
- /admin/academy در LearningManagement تب Placement Tests با PlacementBank. src/lib/server-auth.requireAdmin و requireUser. src/server/academy/placement-learner و placement-targets مسیر مشترک Foundations 1.1 و Technical 2.0 و استثنای ACADEMY_DIRECT_UNTIL_PLACEMENT را کنترل می‌کنند. managed.openPlayback/reportPlayback/hlsFile/takeLessonQuiz/takeFinal و path.learningPath و catalog.eligible دست‌نخورده بمانند.
- AcademyPlacementRevision روی locale و revision یکتا است و انتشار آن رفتار مجوز آموزشی را عوض می‌کند. برای initial_assessment همان الگوی نسخه JSON و تلاش منجمد را در جداول مستقل از lesson_quiz و certificate استفاده می‌کنیم. تغییر مسیر قبلی فقط پشت فلگ. کاربر و اشتراک با active-subscription.getActiveSubscription و subscription-policy. زبان‌های موجود en و fa، کلید عمومی فارسی موقتاً خاموش است. انتخاب محلی آزمون برای هر دو زبان.
- طبق docs/placement-release-2026-12-12-fa.md در زمان ثبت، نسخه انگلیسی ۲۰سؤالی پیش‌نویس و تعداد تلاش صفر بوده. وضعیت امروز سرور بدون اتصال به داده واقعی قابل تأیید نیست. ۷۷ migration اولیه روی PostgreSQL جدا و ۳۴ تست test:academy موفق. build و typecheck پایه در .runtime/dna/base-*.log. دستورهای package.json شامل db:deploy، db:generate، test، test:academy، typecheck، lint و build است. next.config.js خطای تایپ و lint را در build نادیده می‌گیرد، جداگانه بررسی شوند.

|نقش|ورودی و تاریخچه|ادامه|
|---|---|---|
|مهمان|ورود با redirect داخلی|بدون داده|
|رایگان|رایگان|فقط درس مجاز|
|Coach|رایگان و تکمیلی با اعتبار جاری|مبانی و ابزار مجاز|
|Full Path|رایگان و تکمیلی با اعتبار جاری|درس طبق پیش‌نیاز بدون خرید مجدد|
|Legacy|رایگان|دسترسی قبلی طبق eligibility|
|مدیر|پنل خصوصی و شبیه‌سازی|بدون اثر آماری یا اعطای دسترسی|

بازگشت با ASSESSMENT_ENABLED خاموش و بازگرداندن build و Prisma Client قبلی، حفظ همه جدول‌ها و نسخه‌ها. جزئیات در runbook پایانی.
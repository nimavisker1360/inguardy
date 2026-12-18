# ممیزی نهایی اشتراک Inguardy V2

۱۷ دسامبر ۲۰۲۶ · [سایت](https://inguardy.com/pricing) · شناسهٔ ساخت UkKPEafDvv0LGMdc6x9jY

**نتیجهٔ تصمیم فروش** — اصلاحات محدود Pricing و پاسخ به درخواست تکراری منتشر و بررسی شدند. ادامهٔ فروش با سقف فعلی به پایش نیاز دارد. برای تأیید بی‌قیدوشرط هر ۷۵ وعده و افزایش سهمیه شواهد کافی وجود ندارد. Mentor و Optimizer خاموش مانده‌اند. این دو مورد در شمار ۷۵ قابلیت نیستند.

[ماتریس ۷۵ قابلیت](subscription-v2-feature-matrix.json) · [آزمون‌ها](subscription-v2-test-results.json) · [هزینه](subscription-v2-ai-cost-analysis.md) · [جدول تعاملی و تصاویر](subscription-v2-evidence/index.html)

## نتیجهٔ بازبینی ده بخش قبلی

این تقسیم‌بندی بر اساس موضوع گزارش‌های پروژه است. رنگ هر ردیف فقط دامنه‌ای را پوشش می‌دهد که در همان ردیف توضیح داده شده است.

| حوزه | وضعیت | آنچه بررسی شد |
| --- | --- | --- |
| ۱. کاتالوگ و Whop | 🟢 LIVE & VERIFIED | هشت نگاشت، USD، مبلغ و مدت با خواندن دادهٔ پلن و کاتالوگ عمومی تطبیق یافت. [نتیجه بدون شناسهٔ خارجی](subscription-v2-evidence/catalog.log) |
| ۲. چرخهٔ مالی | 🟢 IMPLEMENTED & TESTED | ۲۵ سناریوی محلی و یکپارچگی وب‌هوک در محیط ایزوله. خرید واقعی آزمون نشد. |
| ۳. دسترسی و مشترکان قبلی | 🟢 IMPLEMENTED & TESTED | هشت بسته، کاربران آزمایشی رایگان، مهمان، منقضی، مستردشده و Legacy. مقایسهٔ snapshot و سقف مؤثر در Billing، AI و بک‌تست |
| ۴. اعتبار و بودجه | 🟡 IMPLEMENTED BUT DISABLED | سهمیهٔ فعلی فعال است. پیشنهاد افزایش و سقف‌های اختیاری هزینهٔ هر کاربر فقط در آزمایشگاه اجرا شدند. |
| ۵. بک‌تست و بازار | 🟠 PARTIALLY IMPLEMENTED | مرز سهمیه‌ها و موتور آزمایش شدند. پوشش پنج سال برای همهٔ نمادها وجود ندارد. |
| ۶. Academy | 🟠 PARTIALLY IMPLEMENTED | محتوای منتشرشده، پخش نمونه، نمره و قفل درس بررسی شدند. صدور نهایی گواهی هنوز آزمون کامل ندارد. |
| ۷. برنامهٔ رشد | 🟢 IMPLEMENTED & TESTED | سه نمایه، تکالیف، توقف، ادامه، نگهداری وضعیت، مرور و دورهٔ بعدی. دامنهٔ یادآوری درون برنامه است. |
| ۸. DNA و پیشنهاد | 🟢 IMPLEMENTED & TESTED | ۱۵ پاسخ، ذخیره، ادامه، بازخوانی گزارش، دلایل و انتخاب مستقل. ورود و بازگشت در مرورگر آزمایشی |
| ۹. Pricing، Subscribe و مقایسه | 🟢 LIVE & VERIFIED | ۷۵ سطر، ۲۲ تفاوت، ۸ عرض، دو جهت و دو تم. [اندازه‌گیری تولید](subscription-v2-evidence/live-ui.json) |
| ۱۰. حساب، مدیریت و آمادگی | 🟠 PARTIALLY IMPLEMENTED | مسیرهای خصوصی در نسخهٔ آزمایشی، محافظت مسیرهای زنده، پرداخت شبیه‌سازی‌شده و محدودیت زبان در بخش‌های بیرون Pricing |

## حقوق خرید جدید و علت یکسان بودن AI

| روز | Coach دلار | Full Path دلار | فعلی هر دو در روز | هدف Coach | هدف Full Path |
| --- | --- | --- | --- | --- | --- |
| ۳۰ | ۴۹ | ۱۴۹ | ۳ | ۳ | ۱۰ |
| ۹۰ | ۱۲۹ | ۳۹۹ | ۳ | ۵ | ۱۵ |
| ۱۸۰ | ۲۳۹ | ۷۴۹ | ۳ | ۷ | ۲۰ |
| ۳۶۵ | ۴۱۹ | ۱۲۹۹ | ۱۰ | ۱۰ | ۳۰ |

نسخهٔ ۳ دسترسی‌ها سقف کنونی را تعیین می‌کند. پیشنهاد در سیاست هزینهٔ نسخهٔ ۱ ذخیره است و proposalActive مقدار false دارد. اجرای پیشنهاد نیازمند انتشار حقوق جدید با توجه به حقوق ثابت سفارش و اشتراک‌های قدیمی است. ۱۵ وزن عملیاتی فعلی همگی یک هستند. سقف روزانه، ماهانه و گروه پرهزینه تنظیم نشده است. هیچ سقف یا وزن عمومی تغییر نکرد.

- رزرو، ثبت مصرف، هم‌زمانی، تلاش تکراری، تسویهٔ مجدد، آزادسازی پس از خطا، تغییر روز و منطقهٔ زمانی، سابقه، وزن متفاوت و رقابت بر سر بودجه در تست‌های [اعتبار](subscription-v2-evidence/ai-cost-integration-retest.log) و [نسخهٔ توسعه](subscription-v2-evidence/usercost.log) بررسی شد. خطای مسیر قدیمی برای کلید تکراری اکنون ۴۰۹ است. تکرار همان خطای قدیمی با ارائه‌دهندهٔ واقعی آزمون نشد.
- هر هشت بسته در پایگاه مستقل با سهمیهٔ هدف در [دور دوم](subscription-v2-evidence/proposal2.log) و [دور سوم](subscription-v2-evidence/proposal3.log) گذشتند. در دور اول Full Path سالانه ۲۳ رزرو از ۲۹ جای باقی‌مانده را پذیرفت. علت قطعی تعیین نشد. این نتیجه برای ظرفیت‌سنجی تولید کافی نیست.
- [تست دستی](subscription-v2-evidence/manual.json) ساخت استراتژی، Playbook، ثبت پاسخ و نمایش در سابقه را در هر دو پلن بدون افزایش مصرف تأیید کرد. نوشتن مجدد نسخهٔ کهنه ۴۰۹ گرفت. ثبت معاملهٔ دستی در Free ممنوع بود. یادداشت و تمرکز روزانه پس از خواندن مجدد حفظ شدند. ثبت نشانی تصویر آزموده شد. تأیید مرور ناقص ۴۲۲ گرفت. [نتایج ژورنال](subscription-v2-evidence/journal.json)
- اجرای محاسباتی بک‌تست بدون برداشت AI گذشت. گزارش یا توضیح مبتنی بر مدل مسیر مصرف جداگانه دارد. هشدارهای پنل در ۸۰ و ۱۰۰ درصد بودجه تعریف شده‌اند. رسیدن اعلان خارجی یا فعال شدن هشدار ماهانه در تولید احراز نشد.
- فقط یک رویداد موفق قابل مشاهده بود. هزینهٔ توکنی آن ۰٫۰۱۷۹۴۴ دلار است. هیچ میانگین واقعی به تفکیک هشت بسته، هزینهٔ واقعی تصویر یا صورتحساب نهایی تأیید نشده است. در سناریوی سهم مساوی و مصرف کامل هدف، هزینهٔ ۳۰ روز AI برای ۱۰۰، ۵۰۰، ۱۰۰۰ و ۵۰۰۰ نفر به ترتیب ۵۰۱٫۱۸، ۲۵۰۵٫۸۹، ۵۰۱۱٫۷۸ و ۲۵۰۵۸٫۹۲ دلار است. در سناریوی فشار، حاشیهٔ سالانهٔ Coach و Full Path به ۲۹٫۵ و ۳۳٫۶ درصد پیش از هزینهٔ ثابت می‌رسد. [فرض‌ها، کارمزد، سربه‌سر و حساسیت](subscription-v2-ai-cost-analysis.md)

## قابلیت‌های توسعه و برنامهٔ رشد

**🟠 PARTIALLY IMPLEMENTED · AI Trading Mentor** — در نسخهٔ قبلی به عنوان قابلیت مستقل عملیاتی نبود. کد جدید در محیط توسعه به INGUARDY_MENTOR و مجوز مؤثر وابسته است. Coach فقط پیش‌نمایش برچسب‌دار می‌گیرد. Full Path آزمایشی گزارش ۷ و ۳۰ روزه، تمرکز، تعداد و نمونهٔ شواهد، نقاط قوت و خطا، پیشنهاد تمرین و درس و چهار پنجرهٔ هفتگی دارد. داده از ژورنال، منبع معامله، سیاست ریسک، روان‌شناسی، راهبرد، چک‌لیست، ارزیابی و یادگیری خوانده می‌شود. بازورود زیر پنج دقیقه پس از زیان در همان حساب صرفاً علامت احتمالی است. تعداد ورود نسبت به محدودیت هر حساب در روز UTC سنجیده می‌شود.

با نمونهٔ ناکافی گزارش محدود می‌شود. درخواست مدل به حداقل پنج معامله و نشانه‌ای با حداقل سه مشاهده احتیاج دارد. مدل فقط یک گزینه از شواهد محاسبه‌شده را انتخاب می‌کند. گفتگو و تاریخچهٔ پایدار مکالمه، نتیجهٔ موفق ارائه‌دهندهٔ واقعی، مرورهای خودکار، اتصال واقعی به کارگزار و نمایش تجاری کامل تأیید نشده‌اند. قابلیت به کارت، منو یا ماتریس فروش تولید اضافه نشد.

**🟠 PARTIALLY IMPLEMENTED · AI Strategy Optimizer** — مسیر توسعه با INGUARDY_OPTIMIZER و مجوز Full Path از صف و موتور فعلی استفاده می‌کند. ۹ ترکیب فاصلهٔ توقف ۰٫۹، ۱ و ۱٫۱ برابر با هدف‌های ۱، ۱٫۵ و ۲R. رتبه‌بندی با بخش ابتدایی ۷۰٪ و حداقل ۲۰ معامله انجام می‌شود. فقط گزینهٔ منتخب در ۳۰٪ پایانی ارزیابی می‌شود. سقف ۱۲ هزار کندل اصلی، ۲۴ هزار کندل دقیقه‌ای و کنترل زمان ۴۵ ثانیه بین اجراها وجود دارد. این‌ها محدودیت سخت حافظه یا زمان سیستم‌عامل نیستند.

آزمایش روی طلا، منحنی سرمایه، افت، جدول پارامترها، سهمیه و سابقه از نتایج محاسباتی استفاده کرد. هیچ‌یک از ۹ ترکیب در آموزش سود مثبت نداشت. نتیجهٔ منتخب روی ۴۰ معاملهٔ کنارگذاشته‌شده حدود منفی ۱۴٫۰۴ بود. هیچ معاملهٔ خارجی ارسال نشد. هزینهٔ نمایش‌داده‌شده یک اجرا و صفر اعتبار AI است. توضیح اختیاری جداست. اسپرد، کمیسیون و لغزش از قواعد موتور می‌آیند. آزمون مستقل همهٔ تنظیمات هزینه، مقایسهٔ جامع چند جلسه و چند تایم‌فریم، لغو وسط همین شبکه، ذخیره تا انتها، توضیح واقعی AI یا تضمین نبود سوگیری انجام نشده است. مقایسه و walk-forward موجود همچنان مستقل‌اند. [آزمون موتور](subscription-v2-evidence/improved.log)

**🟢 IMPLEMENTED & TESTED · Growth Plan** — در سه نمایهٔ بدون معامله، شش معامله با مشکل ریسک و ۲۵ معامله با کمبود مرور روان‌شناسی، اولویت‌ها به‌ترتیب آموزش، ریسک و روان‌شناسی بودند. ساختار ۳۰ روزه مشترک است و اولویت بر پایهٔ شواهد تغییر می‌کند. دادهٔ واقعی مشتری استفاده نشد. درس، تقویم، فعالیت‌های ژورنال و تمرین، مالکیت، شواهد ناقص، چهار مرور، ارزیابی نهایی، آرشیو، تمدید و دورهٔ بعدی در [یکپارچگی رشد](subscription-v2-evidence/growth-integration-retest.log) آزموده شدند. در مرورگر پس از تازه‌سازی و ورود مجدد همان شمارهٔ روز دیده شد. [حساب‌ها](subscription-v2-evidence/account-ui.json)


## موتور و آرشیو بازار

**🟢 IMPLEMENTED & TESTED** — برای آزمایش مرزی، جایگاه‌های پیشین با دادهٔ مستقل پر شدند. خود اجرای ۲۰ و ۵۰ از موتور عبور کرد. تکرار همان کلید کار اضافه نساخت و ۲۱ و ۵۱ رد شدند. با خارج شدن رکورد از پنجرهٔ شناور ۲۴ ساعت ظرفیت آزاد شد. در رقابت یک جایگاه از شش درخواست فقط یکی پذیرفته شد. شکست یا لغو جایگاه را تا پایان پنجره نگه می‌دارد و تلاش مجدد همان کار جداست. مجوز در تغییر وضعیت پلن، انقضا و تمدید بررسی شد. [شواهد](subscription-v2-evidence/market-access-integration-retest.log)

**🟠 PARTIALLY IMPLEMENTED** — [جدول ۴۹ ترکیب](subscription-v2-evidence/coverage.json) منبع، بازهٔ UTC، تعداد کندل و نسبت تعداد به کل بازهٔ تقویمی را دارد. این نسبت زمان تعطیلی بازار را هم در مخرج دارد. شمارش از کپی آرشیو مرجع و تجمیع واقعی انجام شد. جریان خصوصی کارگزار وارد شمارش نشد.

| نماد | M1 | M5 | M15 | M30 | H1 | H4 | D1 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| XAUUSD | 120611 | 354053 | 117853 | 58791 | 29265 | ۰ | ۰ |
| BTCUSD | 97887 | 19572 | 6522 | 3258 | 1627 | ۰ | ۰ |
| EURUSD، GBPUSD، USDJPY، NAS100 و US30، هر کدام | ۰ | ۰ | ۰ | ۰ | ۰ | ۰ | ۰ |

طلا در M5 تا H1 از ۱ اکتبر ۲۰۲۱ تا ۳۰ سپتامبر ۲۰۲۶ و در M1 از ۱ ژوئن ۲۰۲۶ است. بیت‌کوین فقط از ۲۰ ژوئیه تا ۲۵ سپتامبر ۲۰۲۶ در آرشیو مرجع دیده شد. صفر یعنی منبع مرکزی فعال برای این مسیر تأیید نشد. دادهٔ خام ذخیره‌شده در منبعی دیگر یا دادهٔ خصوصی MT5 دسترسی عمومی ایجاد نمی‌کند. سقف یک و پنج سال تابع موجودی منبع است. صفحهٔ زنده اکنون به تفاوت پوشش و احتمال شکاف اشاره می‌کند.

اجرای مستقل طلا بدون MT5 در ۳ تا ۲۸ اوت ۲۰۲۶ با ۱۸۳۲ کندل M15 و ۵۴۹۶ کندل M5 به ۱۱۵ معاملهٔ محاسباتی رسید. دادهٔ ناقص و دسترسی خارج از سقف بررسی شد. در رادار، Basic تحلیل یک محدوده و Advanced سه محدوده و بررسی sweep دارد. این محاسبه از کندل، برآورد نقدینگی است. مشاهدهٔ دفتر سفارش واقعی به منبع معتبر جداگانه وابسته است. دادهٔ زندهٔ کارگزار و صحت تمام سیگنال‌ها تأیید نشدند.

## آموزش، پیشنهاد و زبان

| انتشار | ویدیو | ماژول | آزمون | زمان ذخیره‌شده به میلی‌ثانیه | نمایش |
| --- | --- | --- | --- | --- | --- |
| مقدماتی | ۱۰ | ۱ | ۱۰ | ۴۴۴۳۰۰۰ | ۱ ساعت و ۱۴ دقیقه |
| تکنیکال | ۳۸ | ۹ | ۳۸ | ۱۵۱۵۱۹۶۰ | جزئی از Full Path |
| کل | ۴۸ | ۱۰ | ۴۸ | ۱۹۵۹۴۹۶۰ | ۵ ساعت و ۲۷ دقیقه |

از ۴۳ مورد تکنیکال، پنج مورد پردازش‌شده اما منتشرنشده در بخش‌های ۱۱٫۱ تا ۱۱٫۵، بدون نسخهٔ زنده‌اند. دلیل عملی اختلاف، فیلتر انتشار است. علت تصمیم تحریریه دربارهٔ آن پنج مورد مشخص نیست. فایل مستقل Course Index برای تطبیق کامل پیدا نشد. همهٔ فایل‌های آموزشی پخش و بازبینی محتوایی نشدند. هیچ ویدیو در تولید ساخته یا منتشر نشد. [کاتالوگ](subscription-v2-evidence/catalog.json) از دادهٔ منتشرشده استفاده می‌کند.

آزمون‌های هر درس پنج سؤال با حداقل ۸۰٪ دارند. پخش نمونه، جلوگیری از پرش، ورود مجدد، شکست، تکرار، تلاش هم‌زمان، قفل درس و نگهداری پیشرفت در محیط مستقل بررسی شد. در سناریوهای پلن از پیشرفت آزمایشی استفاده شد. آزمون رسانه روی نمونهٔ تست بود. دروازهٔ گواهی برای Coach بسته و برای Full Path باز بود. صدور نهایی برای یک هنرجوی کامل آزمایش نشد. [شاهد پخش](subscription-v2-evidence/academy-preview-test3.log)

مسیر صفحهٔ اصلی به ورود از طریق Free Assessment روی دامنهٔ اصلی آزموده شد. بخش بعدی با حساب آزمایشی انجام شد. در سؤال دوم ذخیره، خروج، ادامه و بارگذاری مجدد آزمایش شد. بعد از پانزده سؤال، پروفایل و دلایل پیشنهاد Full Path پایدار ماندند. کاربر Coach نود روزه را انتخاب کرد. درخواست رهگیری‌شده فقط کلید و نام فنی بسته داشت. پاسخ و مقصد Whop در مرورگر شبیه‌سازی شدند. مسیر مستقیم Full Path نود روزه هم پس از ورود حفظ شد. در حساب‌های دیگر توصیه و انتخاب آزاد بررسی شد. Placement بیست‌سؤالی مستقل است. [مدرک مسیر](subscription-v2-evidence/dna-flow-1797529009975.json)

در Pricing، اعداد، درصد، قیمت، شمارش، مدت درس و محدودیت‌ها بر اساس زبان قالب‌بندی شدند. URL و کلید فنی لاتین ماندند. نمایش فارسی با پارامتر lang=fa در Pricing و Subscribe بررسی شد. پرچم عمومی فارسی قبلاً خاموش بوده و تغییری نکرده است. حفظ یکپارچهٔ فارسی در Login، Assessment، Premium و Billing و تمام تاریخ‌ها و ساعت‌ها تأیید نشده است. قابلیت انتخاب تم در محدودهٔ قیمت‌گذاری آزموده شد. تم نوار عمومی سایت ممکن است متفاوت باشد.

## پرداخت و ایمنی

[۲۵ سناریوی موفق و صفر شکست](subscription-v2-evidence/sandbox.log) در شبیه‌ساز مستقل اجرا شدند. این عدد جزئی از ۱۴۹ تست اسکریپت است. در [یکپارچگی](subscription-v2-evidence/lab.log) امضا، پیام قدیمی، تنظیمات، رویداد تکراری، دو رویداد هم‌زمان، تمدید، انقضا، برگشت جزئی و کامل، اختلاف، اشتراک قدیمی، دسترسی ثابت و غیرفعال بودن ارتقای عمومی بررسی شدند. بازپرداخت یا بازگشت رویداد نباید دسترسی مستردشده را زنده کند. آزمون قدیمی پرچم لغو انتظار منسوخ داشت و با قرارداد فعلی دوباره اجرا شد. هیچ سفارش، تراکنش، بازپرداخت یا ارسال ایمیل واقعی برای آزمون انجام نشد. درگاه میزبانی‌شده با کارت آزمایشی خارجی نیز در این دور استفاده نشد. سند آزمایش نسخهٔ ساخته‌شده به‌روز شد و گواه قبلی کارت و وب‌هوک حفظ شد.

## آزمون، انتشار و بازگشت

- **۴۵۷ آزمون ثبت‌شده در ده مجموعه، صفر شکست نهایی**. هشت مجموعهٔ سرور به ترتیب ۷۷، ۳۴، ۵۷، ۱۶، ۱۴۹، ۲۱، ۵ و ۹۱ آزمون داشتند. سه تست آفلاین پرداخت و چهار تست Mentor و Optimizer در ویندوز اجرا شدند. شمارش شامل آزمایش‌های مجزا روی کد توسعه است. ۵۸ تست هم‌پوشان محلی، تکرار NOWPayments، آزمون‌های مرورگر و یکپارچگی دوباره جمع نشده‌اند. [سرور](subscription-v2-evidence/totals.log) · [پرداخت آفلاین](subscription-v2-evidence/tron.log) · [توسعه](subscription-v2-evidence/tools.log)
- **آزمون‌های اولیهٔ ناموفق** شامل ۴ مورد آموزش Coach از ۶۴ بررسی بود. با اصلاح فرض دادهٔ آزمون، چهار مورد بازآزمایی شدند. آزمون‌های دیگر نیاز به نمونهٔ درس، نسخهٔ بانک سؤال، وضعیت trial و آرشیو طلا داشتند. ۱۷ آزمون مرزی و ۹ دورهٔ دسترسی نیز گذشتند. در مرورگر ۱۷ نقش از ۱۸ نقش بار نخست موفق شدند. ورود Coach محدود شد و [تکرار جداگانه](subscription-v2-evidence/journey-retry.json) موفق بود. انتظار قدیمی برچسب، حروف بزرگ، انتخابگر تکراری، زمان آماده شدن رابط و ۴۲۹ با اصلاح آزمون و فاصله‌گذاری رفع شدند. محدودیت ورود تغییر نکرد. [دور اول](subscription-v2-evidence/journey.json)
- **🔒 BLOCKED** — چهار کنترل API و تحلیل انضباط گذشتند. مرحلهٔ مرورگر اسکریپت سرور به Chrome نصب‌نشده وابسته بود. آزمون مستقل Chrome روی ویندوز انجام شد. تکرار عین همهٔ اسکریپت‌های قدیمی پروژه، مرورگرهای دیگر، آزمون با صفحه‌خوان، آزمون بار ۵۰۰۰ کاربر و سنجش عملکرد تمام مسیرهای خصوصی تکمیل نشده است.
- **انتشار** — TypeScript جداگانه روی نسخهٔ انتشار و محیط محلی موفق شد. lint با ۱۵۲ هشدار و بدون خطای مسدودکننده تمام شد. ساخت ۱۰۳ صفحهٔ ایستا با هشدار کش webpack و مقادیر غایب Google در آزمایشگاه پایان یافت. در پایگاه مستقل ۸۵ مهاجرت و اجرای مجدد بررسی شد. پایگاه تولید مهاجرت جدید نداشت.
- پیش از تغییر، پشتیبان داده، سورس، زیرساخت و SQLite تهیه شد. بازیابی PostgreSQL روی سوکت جداگانه و بررسی شاخص‌ها انجام شد. بلافاصله پیش از فعال‌سازی نیز یک dump تازه به‌طور کامل خوانده شد و سلامت نسخهٔ تازهٔ SQLite بررسی شد. [هش پشتیبان](subscription-v2-evidence/backups.sha) و [هش نهایی](subscription-v2-evidence/immediate-digests.txt) ثبت شد. فایل‌های حساس فقط روی سرور در مسیر محافظت‌شدهٔ subfinal-20261217-r1/private ماندند. نسخهٔ قبلی x5YJmCxoSlcoaZZwxit2i و پیکربندی قبلی برای بازگشت حفظ شد. بازگشت واقعی تولید انجام نشد.
- انتشار با سرویس دوم و بازگشت ترافیک به سرویس اصلی انجام شد. هشت سرویس فعال، ۲۴۲ مسیر در مانیفست و ۵۴ فایل انتخابی شامل ۱۹۵۷۸۰۵ بایت از دامنه با خروجی ساخت تطبیق یافتند. شناسهٔ ساخت در HTML دامنه و فرایند اصلی یکسان بود. [گزارش انتشار](subscription-v2-evidence/publish.log)
- هفت فایل طبق [مانیفست SHA-256](subscription-v2-evidence/sums) منتشر شدند. کارت Free پنج مزیت و پیام بی‌نیازی از کارت بانکی دارد. اعتبار روی هر کارت پولی یک بار در نکات پلن است. ترتیب مزایا، متن تاریخچه و رادار، فیلترها، جزئیات و اعداد، فضای بارگیری و خطای رزرو تکراری اصلاح شدند. هستهٔ مشترک و مؤلفه‌های توسعه به صورت بستهٔ کامل به تولید کپی نشدند.
- HEAD محلی 48d73ee962f7b59d04e3be567b1ba51ea1ce85fd است. درخت محلی از قبل تغییرات دیگری داشت و انتشار سرور مبنای Git مستقل نداشت. تطبیق با commit اختصاصی انتشار قابل ادعا نیست. مبنای تطبیق نسخهٔ قبلی سرور، هفت هش محلی و مقصد و شناسهٔ ساخت است.
- در مقایسهٔ یازده جدول بین دو برداشت، فقط Trade تغییر کرد. همهٔ ۱۶۲۰ شناسه برقرار بودند. در سه رکورد MT5_DIRECT مقدار سود و زیان و زمان ویرایش تغییر داشت. علت قطعی تغییر از هش مشخص نمی‌شود. هیچ دادهٔ زنده‌ای بازگردانی نشد. هش Subscription، Payment، CheckoutOrder، Plan، مصرف AI و وضعیت آموزش و DNA ثابت بود. تنظیمات محافظت‌شده و روش‌های پرداخت عمومی با مبنا برابر بودند.
- آزمون ۳۲ ترکیب در پیش‌نمایش و یک بار دیگر در تولید انجام شد. عرض‌ها ۳۶۰، ۳۹۰، ۴۳۰، ۷۶۸، ۱۰۲۴، ۱۳۶۶، ۱۴۴۰ و ۱۹۲۰ پیکسل بودند. حالت روشن روی Pricing و تیره روی Subscribe با دو زبان اجرا شد. در عناصر سنجیده‌شده سرریز افقی، بریدگی عرضی یا ناترازی دکمه‌های دسکتاپ ثبت نشد. جست‌وجو، تفاوت‌ها، بازنشانی، باز و بسته کردن، جزئیات با صفحه‌کلید و [ثابت ماندن سربرگ در چهار نقطه](subscription-v2-evidence/live-landing.json) گذشتند. axe در هشت نمونهٔ زنده و هشت پیش‌نمایش در بخش قیمت‌گذاری خطایی گزارش نکرد. آماده شدن اولیه با فونت در چهار مشاهدهٔ زنده ۲٫۱۳ تا ۳٫۵۶ ثانیه و بیشترین جمع جابه‌جایی زودهنگام حدود ۰٫۰۹۳ بود. این سنجش کوتاه جایگزین آمار میدانی کاربران نیست.

## موارد باقی‌مانده و تصمیم‌ها

۱. پیش از افزایش AI، تعیین سقف مالی، وزن‌ها، رویهٔ مشترکان فعلی و تأیید شما لازم است. یک نمونهٔ واقعی و نتیجهٔ ناپایدار اولین آزمون فشار، مبنای کافی برای افزایش عمومی نیست.

۲. عرضهٔ Mentor و Optimizer به تکمیل جریان‌های ذکرشده، آزمون ارائه‌دهنده، کنترل منابع، ممیزی مجدد و تصمیم تجاری نیاز دارد. پرچم Upgrade خاموش می‌ماند.

۳. برای پوشش بیشتر بازار، منبع و مجوز داده باید تعیین شود. پنج درس منتشرنشده نیازمند بازبینی مسئول محتوا هستند. فعال‌سازی سراسری فارسی تصمیم جداگانه‌ای است.

۴. ۹ قابلیت بدون آزمون مستقل و ۳۷ مورد دارای شواهد جزئی در جدول مشخص شده‌اند. این‌ها اولویت تکمیل پیش از تأیید تمام وعده‌های عمومی هستند. نبود آزمون به‌تنهایی اثبات خرابی عملکرد نیست. موردی صرفاً با دیدن دکمه یا پاسخ ۲۰۰ تأیید عملی نگرفته است.


## جدول ۷۵ قابلیت

در هر چهار دوره ۷۵ سطر و ۲۲ تفاوت بین دو پلن پولی وجود دارد. اعداد جدول برای ۱۸۰ روز هستند. علامت ✓ یعنی مشمول پلن و خط تیره یعنی خارج از پلن. شرح پیاده‌سازی، API، مدل‌ها، پرچم، سقف چهار دوره و آزمون خاص هر ردیف در [ماتریس](subscription-v2-feature-matrix.json) آمده است. 🟢 در دامنهٔ اجرای مشخص، 🟠 برای پیاده‌سازی یا آزمون ناقص و ⚪ برای نبود آزمون عملکرد مستقل است.

| شماره | قابلیت | Free | Coach | Full Path | نتیجه |
| --- | --- | --- | --- | --- | --- |
| 1 | Trader DNA Assessment | ✓ | ✓ | ✓ | 🟢 IMPLEMENTED & TESTED |
| 2 | Trader Profile | ✓ | ✓ | ✓ | 🟢 IMPLEMENTED & TESTED |
| 3 | Strengths & Weaknesses | ✓ | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 4 | Personalized Recommendations | ✓ | ✓ | ✓ | 🟢 IMPLEMENTED & TESTED |
| 5 | Manual Trade Entry | — | Unlimited | Unlimited | 🟢 IMPLEMENTED & TESTED |
| 6 | MT5 Synchronization | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 7 | Trade Management | — | ✓ | ✓ | 🟢 IMPLEMENTED & TESTED |
| 8 | Daily Journal | — | ✓ | ✓ | 🟢 IMPLEMENTED & TESTED |
| 9 | Trade Screenshots | — | Unlimited | Unlimited | 🟠 PARTIALLY IMPLEMENTED |
| 10 | Trade Review | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 11 | Account Management | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 12 | Psychological Review | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 13 | Strategy Builder | — | Unlimited | Unlimited | 🟢 IMPLEMENTED & TESTED |
| 14 | Manual Playbooks | — | Unlimited | Unlimited | 🟢 IMPLEMENTED & TESTED |
| 15 | AI Playbook Generator | — | New drafts | Create + revise | 🟠 PARTIALLY IMPLEMENTED |
| 16 | Pre-Trade Checklist | — | Unlimited | Unlimited | 🟢 IMPLEMENTED & TESTED |
| 17 | During-Trade Checklist | — | Unlimited | Unlimited | 🟠 PARTIALLY IMPLEMENTED |
| 18 | Post-Trade Checklist | — | Unlimited | Unlimited | 🟠 PARTIALLY IMPLEMENTED |
| 19 | Checklist History | — | Unlimited | Unlimited | 🟢 IMPLEMENTED & TESTED |
| 20 | Rule Compliance | — | Unlimited | Unlimited | 🟠 PARTIALLY IMPLEMENTED |
| 21 | Tilt Check | — | ✓ | ✓ | 🟢 IMPLEMENTED & TESTED |
| 22 | AI Credits | — | 3/day | 3/day | 🟢 IMPLEMENTED & TESTED |
| 23 | AI Assistant | — | Shared Credits · 1 | Shared Credits · 1 | ⚪ NOT TESTED |
| 24 | AI Pre-Trade Analysis | — | Shared Credits · 1 | Shared Credits · 1 | ⚪ NOT TESTED |
| 25 | AI Post-Trade Analysis | — | Shared Credits · 1 | Shared Credits · 1 | ⚪ NOT TESTED |
| 26 | AI Chart Analysis | — | Shared Credits · 1 | Shared Credits · 1 | ⚪ NOT TESTED |
| 27 | AI Performance Review | — | Score + feedback | Custom weights + history | 🟠 PARTIALLY IMPLEMENTED |
| 28 | AI Strategy Generation | — | Shared Credits · 1 | Shared Credits · 1 | 🟠 PARTIALLY IMPLEMENTED |
| 29 | AI Weekly Reports | — | Summary | Detailed breakdown | 🟠 PARTIALLY IMPLEMENTED |
| 30 | Trade Chat | — | Shared Credits · 1 | Shared Credits · 1 | ⚪ NOT TESTED |
| 31 | Backtest Report | — | Shared Credits · 1 | Shared Credits · 1 | 🟠 PARTIALLY IMPLEMENTED |
| 32 | Risk Guardian | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 33 | Risk Calculator | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 34 | Daily Loss Protection | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 35 | Drawdown Monitoring | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 36 | Overtrading Detection | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 37 | Risk Alerts | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 38 | Market Replay | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 39 | Liquidity Radar | Demo | Basic | Advanced | 🟠 PARTIALLY IMPLEMENTED |
| 40 | Market Scanner | — | Shared Credits · 1 | Shared Credits · 1 | ⚪ NOT TESTED |
| 41 | Economic Calendar | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 42 | TradingView Charts | — | ✓ | ✓ | ⚪ NOT TESTED |
| 43 | AI Backtest | — | Shared Credits · 1 | Shared Credits · 1 | 🟠 PARTIALLY IMPLEMENTED |
| 44 | Backtest Runs | — | 20/24h | 50/24h | 🟢 IMPLEMENTED & TESTED |
| 45 | Historical Data Range | — | Up to 1 year | Up to 5 years | 🟢 IMPLEMENTED & TESTED |
| 46 | Concurrent jobs | — | 3 | 3 | 🟠 PARTIALLY IMPLEMENTED |
| 47 | Strategy drafts | — | 5/min | 5/min | ⚪ NOT TESTED |
| 48 | Strategy comparison | — | — | Included | 🟢 IMPLEMENTED & TESTED |
| 49 | Walk-forward validation | — | — | Included | 🟢 IMPLEMENTED & TESTED |
| 50 | Performance Dashboard | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 51 | Advanced Reports | — | ✓ | ✓ | ⚪ NOT TESTED |
| 52 | Win Rate Analysis | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 53 | Profit Factor | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 54 | Trading Calendar | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 55 | Session Analysis | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 56 | Risk/Reward Analytics | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 57 | Verified Trading Challenges | — | ✓ | ✓ | 🟢 IMPLEMENTED & TESTED |
| 58 | Leaderboard | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 59 | Prop Firm Tools | — | ✓ | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 60 | Discipline Tracking | — | Basic | Advanced | 🟠 PARTIALLY IMPLEMENTED |
| 61 | Foundations of Trading | — | ✓ | ✓ | 🟢 IMPLEMENTED & TESTED |
| 62 | Technical Analysis Course | — | — | ✓ | 🟢 IMPLEMENTED & TESTED |
| 63 | Video Lessons | — | 10 | 48 | 🟢 IMPLEMENTED & TESTED |
| 64 | Placement Test | 20 questions | 20 questions | 20 questions | 🟢 IMPLEMENTED & TESTED |
| 65 | Learning Modules | — | 1 | 10 | 🟢 IMPLEMENTED & TESTED |
| 66 | Learning Duration | — | 1h 14m | 5h 27m | 🟢 IMPLEMENTED & TESTED |
| 67 | Interactive Quizzes | — | 10 | 48 | 🟢 IMPLEMENTED & TESTED |
| 68 | Personalized Learning Path | — | — | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 69 | Progress Tracking | — | Foundations | ✓ | 🟢 IMPLEMENTED & TESTED |
| 70 | Sequential Unlocking | — | Foundations | ✓ | 🟢 IMPLEMENTED & TESTED |
| 71 | Completion Certificate | — | — | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 72 | New Course Lessons | — | Foundations | ✓ | 🟠 PARTIALLY IMPLEMENTED |
| 73 | Practice plan | — | — | 30 days | 🟢 IMPLEMENTED & TESTED |
| 74 | Weekly progress reviews | — | — | ✓ | 🟢 IMPLEMENTED & TESTED |
| 75 | Practice reminders | — | — | ✓ | 🟢 IMPLEMENTED & TESTED |

## تصاویر

تصاویر زنده فقط مربوط به صفحات عمومی‌اند. سایر تصاویر از نسخهٔ همسان با حساب‌های ساختگی یا از محیط توسعه با پرچم آزمایشی گرفته شدند. Billing بخش تاریخچهٔ Premium است.

| صفحه | محیط | موبایل | دسکتاپ |
| --- | --- | --- | --- |
| Pricing | تولید | [390](subscription-v2-evidence/live-pricing-fa-light-390.png) | [1440](subscription-v2-evidence/live-pricing-fa-light-1440.png) |
| Compare | تولید | [390](subscription-v2-evidence/live-compare-fa-dark-390.png) | [1440](subscription-v2-evidence/live-compare-fa-dark-1440.png) |
| Premium | پیش‌نمایش ایزوله | [390](subscription-v2-evidence/lab-premium-390.png) | [1440](subscription-v2-evidence/lab-premium-1440.png) |
| Billing | پیش‌نمایش ایزوله | [390](subscription-v2-evidence/lab-billing-390.png) | [1440](subscription-v2-evidence/lab-billing-1440.png) |
| Mentor | توسعهٔ ایزوله | [390](subscription-v2-evidence/lab-mentor-390.png) | [1440](subscription-v2-evidence/lab-mentor-1440.png) |
| Optimizer | توسعهٔ ایزوله | [390](subscription-v2-evidence/lab-optimizer-390.png) | [1440](subscription-v2-evidence/lab-optimizer-1440.png) |
| Growth | پیش‌نمایش ایزوله | [390](subscription-v2-evidence/lab-growth-390.png) | [1440](subscription-v2-evidence/lab-growth-1440.png) |
| AI Usage | پیش‌نمایش ایزوله | [390](subscription-v2-evidence/lab-ai-usage-390.png) | [1440](subscription-v2-evidence/lab-ai-usage-1440.png) |
| Admin Matrix | پیش‌نمایش ایزوله | [390](subscription-v2-evidence/lab-matrix-390.png) | [1440](subscription-v2-evidence/lab-matrix-1440.png) |
| AI Cost Center | پیش‌نمایش ایزوله | [390](subscription-v2-evidence/lab-costs-390.png) | [1440](subscription-v2-evidence/lab-costs-1440.png) |

[تمام تصاویر و داده‌ها](subscription-v2-evidence/) · [مجوزها](subscription-v2-evidence/access.json) · [حالات روانی و چالش](subscription-v2-evidence/tilt.json)

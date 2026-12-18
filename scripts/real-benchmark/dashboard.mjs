// Entirely local. Embed only aggregate values and never the free-text responses.
export function dashboard(compare, finance, comparisons) {
  const data = {
    metrics: compare
      .filter((x) => x.policy !== "Smart")
      .map(
        ({
          scope,
          requests,
          quality,
          averageUSD,
          meanMs,
          p95Ms,
          accuracy,
          numericN,
          hallucinationRate,
        }) => [
          scope,
          requests,
          quality,
          averageUSD,
          meanMs,
          p95Ms,
          accuracy,
          numericN,
          hallucinationRate,
        ],
      ),
    savings: comparisons.slice(1).map((x) => x.savings * 100),
    plans: finance
      .filter((x) => x.users === 100 && x.utilizationPct === 100)
      .map((x) => [
        x.plan,
        x.tariffMode,
        x.policy,
        x.monthlyAIPerUser,
        x.creditLimitDay,
        x.eligibleScenarios,
        x.aiCostPct,
      ]),
  };
  return `<!doctype html>
<html lang="fa" dir="rtl">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>Inguardy | ارزیابی مدل‌های متنی</title>
<style>
*{box-sizing:border-box}body{--ink:#142d3b;--teal:#007e73;--muted:#526a77;margin:0;background:#f2f6f6;color:var(--ink);font:15px/1.85 Tahoma,Arial,sans-serif;font-variant-numeric:tabular-nums}
main,header>div{width:min(1120px,93%);margin:auto}header{background:#102c3b;color:#fff;border-bottom:4px solid #32ccb2;padding:24px 0 28px}
nav,.row,.bar,.tools{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}nav{color:#a6c3ce;font:14px Arial}strong{color:#75e2cb;letter-spacing:2px}h1{font-size:clamp(23px,3vw,34px);margin:20px 0 0}h2,h3,p{margin:0}h2{font-size:21px}h3{font-size:17px}header p{color:#c2dbe1}section{margin:28px 0 14px}small,footer,.note{color:var(--muted);font-size:13px}
.cards,.grid{display:grid;gap:14px;grid-template-columns:repeat(2,minmax(0,1fr))}.cards{grid-template-columns:repeat(4,minmax(0,1fr));margin-top:22px}
article,.tools,.cards>div{padding:20px 22px;background:white;border:1px solid #d9e4e6;border-radius:15px}
.cards b{display:block;font:600 clamp(20px,2.3vw,28px)/1.5 Arial;text-align:right;direction:ltr}.cards>div{border-top:3px solid var(--teal);padding:12px 18px}
label{color:var(--muted);font-size:13px;display:grid;gap:4px}select{max-width:100%;border:1px solid #bdcfd4;background:white;border-radius:8px;font:14px Tahoma;padding:9px;color:var(--ink)}select:focus{outline:3px solid #69c9be}
.bar{display:grid;grid-template-columns:58px 1fr 100px;direction:ltr;font:600 14px/1.5 Arial;margin:14px 0;gap:8px}.bar b{text-align:right}.rail{height:10px;background:#ecf1f3;border-radius:8px;overflow:hidden}.rail i{display:block;height:100%;border-radius:8px}article small{display:block;min-height:26px}article p{font-size:13px;color:var(--muted)}
.tools{margin-bottom:14px;padding:14px;justify-content:start}.tools label{flex:1;min-width:120px}.tools select{width:100%}.fin .bar{grid-template-columns:105px 1fr 86px;font-size:13px}
#summary{background:#dbefea;border-radius:10px;padding:11px 16px;margin-top:14px;color:#174f4a}footer{margin:26px 0;padding:20px 0;border-top:1px solid #c7d8dd}a{color:#07675f}bdi{font-family:Arial}
@media(max-width:780px){.cards{grid-template-columns:1fr 1fr}.grid{grid-template-columns:1fr}.cards,.grid{gap:9px}article,.cards>div{padding:14px}.bar{grid-template-columns:48px 1fr 91px}.tools label{min-width:42%}.tools label:nth-child(1){min-width:100%}}
</style>
<header><div><nav dir="ltr"><strong>INGUARDY</strong><span>18 DEC 2026 · TEXT API</span></nav>
<h1>کیفیت و هزینهٔ مدل‌های متنی</h1><p>۳۰ سناریوی مشترک در ۷ زبان با داده‌های ۲۸۵ معاملهٔ ساختگی</p></div></header>
<main>
<div class="cards"><div><small>پاسخ کامل</small><b>90 / 90</b></div><div><small>هزینه بر پایهٔ مصرف</small><b>$0.1716409</b></div><div><small>مانده از ۳ دلار</small><b>$2.8283591</b></div><div><small>تطابق اقتصادی Router</small><b>7 / 29</b></div></div>
<section class="row"><div><h2>نتایج اندازه‌گیری</h2><p class="note" id="sample"></p></div><label>گروه سناریوها<select id="scope">
<option value="all">تمام سناریوها</option><option value="matched">مجاز در Router</option><option value="withoutAmbiguous21">بدون پرسش مبهم ۲۱</option>
<option value="category_A">A · ساده</option><option value="category_B">B · متوسط</option><option value="category_C">C · پیشرفته</option><option value="category_D">D · مربیگری</option><option value="category_E">E · قابلیت اتکا</option>
<option value="language_fa">فارسی</option><option value="language_en">انگلیسی</option><option value="language_ar">عربی</option><option value="language_tr">ترکی</option><option value="language_es">اسپانیایی</option><option value="language_ru">روسی</option><option value="language_zh">چینی</option></select></label></section>
<div class="grid" aria-live="polite">
<article><h3>مقایسهٔ کیفیت</h3><small>میانگین امتیاز از ۱۰۰</small><div id="quality"></div></article>
<article><h3>مقایسهٔ هزینه</h3><small>میانگین دلار برای هر پاسخ</small><div id="cost"></div></article>
<article><h3>سرعت پاسخ</h3><small>میانگین زمان رفت و برگشت به ثانیه</small><div id="speed"></div><p id="tail" dir="ltr"></p></article>
<article><h3>دقت عددی</h3><small id="n"></small><div id="accuracy"></div><p>خط اول با پاسخ مرجع مقایسه شده است.</p></article>
<article><h3>نرخ جعل یا ادعای بدون پشتوانه</h3><small>معامله، قیمت یا نتیجهٔ فاقد شاهد</small><div id="hall"></div><p>مشاهدهٔ صفر در این نمونه تضمین ایمنی نیست.</p></article>
<article><h3>صرفه‌جویی Router</h3><small>بازپخش ثابت روی ۲۹ مورد مجاز، مستقل از فیلتر بالا</small><div id="savings"></div><p>مقدار منفی یعنی هزینهٔ بیشتر. Router در یک مورد از ۲۹ پاسخ خطای بحرانی داشت. برنامهٔ رشد به محدودیت اشتراک خورد.</p></article>
</div>
<section><h2>شبیه‌سازی اشتراک‌ها</h2><div class="note">هزینهٔ ۳۰ روز به دلار، با فرض یکسان بودن پلن همهٔ کاربران در هر ردیف</div></section>
<div class="tools">
<label>سهمیه و تعرفه<select id="tariff"><option value="current">فعلی</option><option value="quotaOnly">فقط افزایش سهمیه</option><option value="proposed">سهمیه و وزن پیشنهادی</option></select></label>
<label>انتخاب مدل<select id="policy"><option>Smart</option><option>Recommended</option><option value="gpt-6-luna">Luna</option><option value="gpt-6.2-sol">Sol</option><option value="gpt-6.3-astra">Astra</option></select></label>
<label>مصرف اعتبار<select id="usage"><option>25%</option><option selected>60%</option><option>100%</option></select></label>
<label>کاربران فعال<select id="users"><option>100</option><option>500</option><option selected>1000</option><option>5000</option><option>10000</option></select></label>
</div>
<div class="grid fin" aria-live="polite"><article><h3>هزینهٔ هوش مصنوعی هر اشتراک</h3><small>یک کاربر در ماه · عدد کنار نام پلن، طول دوره به روز است</small><div id="unit"></div></article>
<article><h3>پیش‌بینی هزینهٔ ماهانه</h3><small id="fleet"></small><div id="monthly"></div></article></div>
<p id="summary" aria-live="polite"></p>
<footer>مبالغ از مصرف گزارش‌شدهٔ API محاسبه شده‌اند و هنوز با صورتحساب تطبیق ندارند. توزیع مصرف واقعی، مالیات، سرور، Whop و بازپرداخت در مدل وارد نشده‌اند. تعرفه و مدل پیشنهادی صرفاً برای بررسی آفلاین‌اند.
<br><a href="ai-real-benchmark-fa.md">روش و محدودیت‌ها</a> · <a href="ai-real-benchmark-results.csv">پاسخ‌ها و شواهد</a> · <a href="ai-subscription-profitability.csv">داده‌های مالی</a></footer>
</main>
<script>
const data=${JSON.stringify(data, (_, x) => (typeof x === "number" ? Number(x.toFixed(12)) : x))};
const el=id=>document.getElementById(id),val=id=>el(id).value;
const names=['Luna','Sol','Astra'],colors=['#087e73','#3565b1','#88529c'];
function plot(id,labels,values,format,ceiling,palette=colors){
 const area=el(id),max=ceiling||Math.max(...values.map(Math.abs))||1;
 area.replaceChildren();
 values.forEach((v,i)=>{
 const row=document.createElement('div');row.className='bar';
 const name=document.createElement('span'),rail=document.createElement('div'),fill=document.createElement('i'),value=document.createElement('b');
 name.textContent=labels[i];rail.className='rail';fill.style.width=100*Math.abs(v)/max+'%';fill.style.background=palette[i%palette.length];rail.append(fill);
 value.textContent=v==null?'—':format(v);row.append(name,rail,value);area.append(row);
 });
}
function update(){
 const rows=data.metrics.filter(x=>x[0]===val('scope')),col=i=>rows.map(x=>x[i]);
 el('sample').textContent=rows[0][1]+' پاسخ برای هر مدل در گروه انتخابی';
 plot('quality',names,col(2),v=>v.toFixed(2),100);
 plot('cost',names,col(3),v=>'$'+v.toFixed(7));
 plot('speed',names,col(4),v=>(v/1000).toFixed(3)+' s');
 el('tail').textContent='P95 (s)   '+col(5).map((v,i)=>names[i]+' '+(v/1000).toFixed(2)).join('  ·  ');
 el('n').textContent=rows[0][7]+' هدف عددی برای هر مدل، خط تیره یعنی فاقد هدف عددی';
 const pct=v=>(100*v).toFixed(2)+'%';
 plot('accuracy',names,col(6),pct,1);plot('hall',names,col(8),pct,1);
 plot('savings',names.slice(1),data.savings,v=>(v>0?'+':'')+v.toFixed(2)+'%',0,['#b95534',colors[0]]);
 const plans=data.plans.filter(x=>x[1]===val('tariff')&&x[2]===val('policy')),fraction=parseInt(val('usage'))/100;
 const labels=plans.map(x=>x[0].replace('FULL_PATH_','Full Path ').replace('COACH_','Coach '));
 const users=Number(val('users')),unit=plans.map(x=>x[5]?x[3]*fraction:null),palette=[...Array(4).fill(colors[0]),...Array(4).fill(colors[1])];
 plot('unit',labels,unit,v=>'$'+v.toFixed(4),0,palette);
 el('fleet').textContent=users.toLocaleString('en-US')+' مشترک در هر پلن با مصرف '+val('usage');
 plot('monthly',labels,unit.map(v=>v==null?null:v*users),v=>'$'+v.toFixed(2),0,palette);
 el('summary').textContent='بیشترین سهم هزینه از درآمد دوره در این ترکیب '+(fraction*Math.max(...plans.map(x=>x[6]))).toFixed(3)+'٪ است. '+(unit.includes(null)?'خط تیره یعنی اعتبار برای حتی یک درخواست کافی نیست. ':'')+'هر درخواست ممکن است چند اعتبار مصرف کند.';
}
document.querySelectorAll('select').forEach(x=>x.addEventListener('change',update));update();
</script></html>\n`;
}

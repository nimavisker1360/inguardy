import { selectOffer, ranges, type Offer } from "@/lib/market-history";
import { Plus, Trash2 } from "lucide-react";
import type { Instrument, Settings } from "@/lib/ai-backtest/rules";
import { button, field, Field, muted, Numeric, type Translate } from "./ui";

export type Account = {
  connection?: string;
  lastSync?: string;
  id: string;
  name: string;
  broker: string | null;
  currency: string | null;
  symbolSpecifications: { symbol: string }[];
};
const blankSpec: Instrument = {
  contractSize: 0,
  tickSize: 0,
  pointSize: null,
  pipSize: null,
  volumeMin: 0,
  volumeMax: 0,
  volumeStep: 0,
  quoteCurrency: "",
};
const defaultHours = { timezone: "UTC", days: [1, 2, 3, 4, 5], start: "", end: "" };

export function DataSettings({
  basic,allowValidation,
  offers = [],
  tx,
  settings,
  accounts,
  update,
  reuse,
  selectFile,
  authorized,
  authorize,
}: {
  basic?: boolean;
  allowValidation?:boolean;
  offers?: Offer[];
  tx: Translate;
  settings: Settings;
  accounts: Account[];
  update: (data: Settings) => void;
  reuse: boolean;
  selectFile: (file: File | null) => void;
  authorized: boolean;
  authorize: (value: boolean) => void;
}) {
  const { dataSource: source, instrument, outOfSample: evaluation, marketClosures: closures } = settings;
  const offer =
    source.kind === "inguardy"
      ? offers.find((o) => o.symbol === settings.symbol && o.provider === source.provider)
      : undefined;
  const periods = offer ? ranges(offer, settings.timeframe) : [];
  const hours = settings.customMarketHours ?? defaultHours;
  const patch = (change: Partial<Settings>) => update({ ...settings, ...change });
  const changeSpec = (change: Partial<Instrument>) => patch({ instrument: { ...blankSpec, ...instrument, ...change } });
  return (
    <div className="space-y-4">
      {basic ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tx("منبع تاریخچه", "Historical data source")}>
            <select
              className={field}
              value={source.kind}
              onChange={(event) => {
                const account = accounts[0];
                if (event.target.value === "inguardy" && offers.length) {
                  update(selectOffer(settings, offers[0]));
                  return;
                }
                if (event.target.value === "mt5" && account)
                  patch({
                    dataSource: { kind: "mt5", accountId: account.id },
                    accountCurrency: account.currency ?? settings.accountCurrency,
                    priceBasis: "bid",
                  });
                else patch({ dataSource: { kind: "csv", filename: "", offsetMinutes: 0 }, priceBasis: "mid" });
                selectFile(null);
              }}
            >
              <option value="inguardy" disabled={!offers.length}>
                Inguardy Market Data{!offers.length ? " · unavailable" : ""}
              </option>
              <option value="mt5" disabled={!accounts.length}>
                My MT5 Broker
              </option>
              <option value="csv">{tx("فایل OHLC / CSV", "Upload CSV")}</option>
            </select>
          </Field>
          <p className={muted}>
            {source.kind === "inguardy"
              ? tx(
                  "قیمت‌های تاریخی اینگاردی بدون نیاز به اتصال بروکر",
                  "Use historical market prices provided by Inguardy. No broker connection required.",
                )
              : source.kind === "mt5"
                ? tx(
                    "قیمت‌های تاریخی بروکر متصل",
                    "Test your strategy using historical prices from your connected broker.",
                  )
                : tx("از تاریخچهٔ خودتان استفاده کنید.", "Use your own historical market data.")}
          </p>
          {offer && (
            <Field label={tx("بازهٔ تاریخی", "Historical period")}>
              <select
                className={field}
                value={
                  periods.find((p) => p.startDate === settings.startDate && p.endDate === settings.endDate)?.n ??
                  "custom"
                }
                onChange={(e) => {
                  const p = periods.find((p) => String(p.n) === e.target.value);
                  if (p) patch({ startDate: p.startDate, endDate: p.endDate });
                  else patch({ startDate: "" });
                }}
              >
                {periods.map((p) => (
                  <option key={p.n} value={p.n} disabled={!p.allowed}>
                    {p.n > 0 ? p.n + " days" : p.n <= -12 ? -p.n / 12 + " year(s)" : -p.n + " months"} · {p.startDate} →{" "}
                    {p.endDate}
                  </option>
                ))}
                <option value="custom">Custom date range</option>
              </select>
            </Field>
          )}
          {!accounts.length && source.kind === "inguardy" && (
            <a className={muted + " underline"} href="/dashboard/accounts">
              Connect MT5
            </a>
          )}
          {!accounts.length && source.kind !== "inguardy" && (
            <p className={muted}>
              {tx(
                "برای فعال شدن MT5 یک حساب مستقیم را متصل یا از سر بگیرید.",
                "Connect or resume a direct MT5 account to enable broker history.",
              )}{" "}
              <a className="underline" href="/dashboard/accounts">
                Connect MT5
              </a>
            </p>
          )}
          {source.kind === "mt5" && (
            <Field label={tx("حساب MT5", "MT5 account")}>
              <select
                className={field}
                value={source.accountId}
                onChange={(event) => {
                  const account = accounts.find((item) => item.id === event.target.value);
                  patch({
                    dataSource: { kind: "mt5", accountId: event.target.value },
                    accountCurrency: account?.currency ?? settings.accountCurrency,
                  });
                }}
              >
                <option value="">{tx("انتخاب حساب", "Select an account")}</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {[account.name, account.broker, account.connection].filter(Boolean).join(" · ")}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {source.kind === "csv" && (
            <>
              <Field label={tx("فایل تاریخچهٔ قیمت", "Historical price file")}>
                <input
                  className={field}
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
                  onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
                />
              </Field>
              <Numeric
                label={tx(
                  "اختلاف ساعت فایل بدون منطقه با UTC (دقیقه)",
                  "UTC offset for unzoned file timestamps (minutes)",
                )}
                min={-840}
                max={840}
                value={source.offsetMinutes}
                onChange={(offsetMinutes) => patch({ dataSource: { ...source, offsetMinutes: offsetMinutes ?? 0 } })}
              />
              <div className={muted}>
                <p>
                  {tx(
                    "ستون‌های زمان، باز، سقف، کف و بسته لازم‌اند. کندل‌های پیش از شروع برای آماده‌سازی اندیکاتورها استفاده می‌شوند.",
                    "Include time, open, high, low and close, with earlier candles to initialize indicators.",
                  )}
                </p>
                {reuse && (
                  <p className="mt-1 break-all font-semibold">
                    {tx("فایل اجرای ذخیره‌شده", "Using saved run file")} <bdi>{source.filename}</bdi>
                  </p>
                )}
              </div>
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={authorized}
                  onChange={(event) => authorize(event.target.checked)}
                />
                {tx(
                  "اجازهٔ بارگذاری و استفاده از این تاریخچه را دارم. فایل برای اجرای مجدد زیر حساب من ذخیره می‌شود.",
                  "I’m authorized to upload and use this history. The file is saved under my account for reruns.",
                )}
              </label>
            </>
          )}
          <Field label={tx("شروع بازهٔ UTC", "Start date (UTC)")}>
            <input
              type="date"
              className={field}
              dir="ltr"
              value={settings.startDate}
              onChange={(event) => patch({ startDate: event.target.value })}
            />
          </Field>
          <Field label={tx("پایان بازهٔ UTC، شامل این روز", "End date (UTC, inclusive)")}>
            <input
              type="date"
              className={field}
              dir="ltr"
              value={settings.endDate}
              onChange={(event) => patch({ endDate: event.target.value })}
            />
          </Field>
          <Numeric
            label={tx("سرمایهٔ اولیه", "Initial capital")}
            value={settings.initialCapital}
            onChange={(initialCapital) => patch({ initialCapital: initialCapital ?? 0 })}
          />
          {source.kind !== "inguardy" && (
            <Field label={tx("ارز حساب", "Account currency")}>
              <input
                dir="ltr"
                className={field}
                value={settings.accountCurrency}
                maxLength={3}
                onChange={(event) => patch({ accountCurrency: event.target.value.toUpperCase() })}
              />
            </Field>
          )}
        </div>
      ) : (
        <>
          <fieldset className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <legend className="px-1 text-sm font-semibold">{tx("هزینه‌های تخمینی", "Estimated costs")}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Numeric
                label={tx("کمیسیون هر لات، برای هر سمت (ارز حساب)", "Commission per lot per side (account currency)")}
                value={settings.commission}
                onChange={(commission) => patch({ commission: commission ?? 0, commissionSource: "manual" })}
              />
              <Field label={tx("منبع اسپرد", "Spread source")}>
                <select
                  className={field}
                  value={settings.spreadMode ?? "fixed"}
                  onChange={(e) => patch({ spreadMode: e.target.value as Settings["spreadMode"] })}
                >
                  <option value="historical" disabled={!!offer}>
                    {tx("پوینت کندل بسته‌شده قبلی", "Historical · previous closed bar (points)")}
                  </option>
                  <option value="fixed">{tx("تخمین دستی", "User defined · fixed")}</option>
                </select>
              </Field>
              {settings.spreadMode !== "historical" && (
                <Numeric
                  label={tx("اسپرد کامل (تیک)", "Full spread (ticks)")}
                  value={settings.spread}
                  onChange={(spread) => patch({ spread: spread ?? 0 })}
                />
              )}
              <Numeric
                label={tx("لغزش هر سمت (تیک)", "Slippage per side (ticks)")}
                value={settings.slippage}
                onChange={(slippage) => patch({ slippage: slippage ?? 0 })}
              />
              <Field label={tx("مبنای قیمت کندل", "Candle price basis")}>
                <select
                  className={field}
                  disabled={source.kind !== "csv"}
                  value={settings.priceBasis}
                  onChange={(event) => patch({ priceBasis: event.target.value as Settings["priceBasis"] })}
                >
                  <option value="mid">{tx("میانهٔ خرید و فروش (Mid)", "Mid")}</option>
                  <option value="bid">{tx("قیمت فروش (Bid)", "Bid")}</option>
                </select>
              </Field>
              <Numeric
                label={tx(
                  "مارجین هر لات به ارز حساب، خالی یعنی بررسی نمی‌شود",
                  "Margin per lot · leave blank to omit check",
                )}
                value={settings.marginPerLot ?? null}
                onChange={(marginPerLot) => patch({ marginPerLot })}
              />
              <Numeric
                label={tx(
                  "نرخ ثابت تبدیل ارز مظنه به حساب، در صورت تفاوت",
                  "Fixed quote-to-account FX rate, if currencies differ",
                )}
                value={settings.quoteToAccountRate}
                onChange={(quoteToAccountRate) => patch({ quoteToAccountRate })}
              />
            </div>
            <label className="mt-3 block text-sm">
              <input
                type="checkbox"
                checked={!!settings.swap}
                onChange={(e) =>
                  patch({
                    swap: e.target.checked
                      ? { long: 0, short: 0, timezone: "America/New_York", rollover: "17:00", tripleDay: 3 }
                      : null,
                  })
                }
              />{" "}
              {tx(
                "سواپ دستی، مبلغ علامت‌دار هر لات در شب کاری به ارز حساب",
                "Manual swap · signed account amount per lot per weekday rollover",
              )}
            </label>
            {settings.swap && (
              <div className="grid gap-2 sm:grid-cols-2">
                {(["long", "short", "tripleDay"] as const).map((k) => (
                  <Numeric
                    key={k}
                    label={k === "tripleDay" ? "Triple day (Mon 1 – Fri 5, off −1)" : k}
                    value={settings.swap![k]}
                    min={k === "tripleDay" ? -1 : -1000000}
                    onChange={(v) => patch({ swap: { ...settings.swap!, [k]: v ?? 0 } })}
                  />
                ))}
                {(["timezone", "rollover"] as const).map((k) => (
                  <Field key={k} label={k}>
                    <input
                      className={field}
                      type={k === "rollover" ? "time" : "text"}
                      value={settings.swap![k]}
                      onChange={(e) => patch({ swap: { ...settings.swap!, [k]: e.target.value } })}
                    />
                  </Field>
                ))}
              </div>
            )}
            {source.kind === "inguardy" && (
              <label className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!!source.zeroConfirmed}
                  onChange={(e) => patch({ dataSource: { ...source, zeroConfirmed: e.target.checked } })}
                />
                {tx("هزینه‌های حذف شده یا صفر را آگاهانه می‌پذیرم.", "I explicitly accept any omitted or zero costs.")}
              </label>
            )}
          </fieldset>
          {source.kind !== "mt5" && (
            <fieldset className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <legend className="px-1 text-sm font-semibold">
                {offer
                  ? "Instrument simulation profile · USD"
                  : tx("مشخصات نماد فایل", "File instrument specifications")}
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tx("ارز مظنه", "Quote currency")}>
                  <input
                    dir="ltr"
                    className={field}
                    maxLength={3}
                    disabled={!!offer}
                    value={instrument?.quoteCurrency ?? ""}
                    onChange={(event) => changeSpec({ quoteCurrency: event.target.value.toUpperCase() })}
                  />
                </Field>
                {(
                  [
                    ["contractSize", tx("اندازهٔ قرارداد (واحد در هر لات)", "Contract size (units per lot)")],
                    ["tickSize", tx("اندازهٔ تیک", "Tick size")],
                    ["pipSize", tx("اندازهٔ پیپ، در صورت استفاده", "Pip size, if used")],
                    ["pointSize", tx("اندازهٔ پوینت، در صورت استفاده", "Point size, if used")],
                    ["volumeMin", tx("حداقل لات", "Minimum lots")],
                    ["volumeMax", tx("حداکثر لات", "Maximum lots")],
                    ["volumeStep", tx("گام لات", "Lot step")],
                  ] as const
                ).map(([key, label]) => (
                  <Numeric
                    key={key}
                    label={label}
                    value={instrument?.[key] ?? null}
                    onChange={(value) =>
                      changeSpec({ [key]: key === "pipSize" || key === "pointSize" ? value : (value ?? 0) })
                    }
                  />
                ))}
              </div>
            </fieldset>
          )}
          <details
            open={settings.market === "other" && settings.calendarMode !== "broker"}
            className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
          >
            <summary className="cursor-pointer text-sm font-semibold">
              {tx("تقویم بازار و تعطیلی‌های استثنایی", "Market calendar and exceptional closures")}
            </summary>
            <p className={`${muted} my-2`}>
              {tx(
                "فارکس بر اساس ساعت نیویورک، رمزارز ۲۴ ساعته و بازارهای دیگر طبق ساعات زیر بررسی می‌شوند. تعطیلی رسمی را با زمان UTC وارد کنید.",
                "Forex follows New York market hours, crypto trades around the clock, and other markets use the schedule below. Enter exceptional closures in UTC.",
              )}
            </p>
            <label className="block text-sm">
              <input
                type="checkbox"
                checked={settings.calendarMode === "manual"}
                onChange={(e) =>
                  patch({
                    calendarMode: e.target.checked ? "manual" : "estimated",
                    customMarketHours: null,
                    extraHours: [],
                  })
                }
              />{" "}
              {tx("ساعت دستی بروکر", "Custom broker hours")}
            </label>
            {(settings.market === "other" || settings.calendarMode === "manual" || settings.customMarketHours) && (
              <div className="mb-3 grid gap-2 sm:grid-cols-2">
                <Field label={tx("منطقهٔ زمانی بازار", "Market timezone")} wide>
                  <input
                    className={field}
                    dir="ltr"
                    value={hours.timezone}
                    onChange={(event) =>
                      patch({ calendarMode: "manual", customMarketHours: { ...hours, timezone: event.target.value } })
                    }
                  />
                </Field>
                <Field label={tx("بازشدن بازار", "Market open")}>
                  <input
                    className={field}
                    type="time"
                    value={hours.start}
                    onChange={(event) =>
                      patch({ calendarMode: "manual", customMarketHours: { ...hours, start: event.target.value } })
                    }
                  />
                </Field>
                <Field label={tx("بسته‌شدن بازار", "Market close")}>
                  <input
                    className={field}
                    type="time"
                    value={hours.end}
                    onChange={(event) =>
                      patch({ calendarMode: "manual", customMarketHours: { ...hours, end: event.target.value } })
                    }
                  />
                </Field>
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  {[
                    tx("یکشنبه", "Sun"),
                    tx("دوشنبه", "Mon"),
                    tx("سه‌شنبه", "Tue"),
                    tx("چهارشنبه", "Wed"),
                    tx("پنجشنبه", "Thu"),
                    tx("جمعه", "Fri"),
                    tx("شنبه", "Sat"),
                  ].map((label, day) => (
                    <label
                      key={day}
                      className="flex items-center gap-1 rounded border border-slate-200 p-1 text-xs dark:border-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={hours.days.includes(day)}
                        onChange={(event) =>
                          patch({
                            calendarMode: "manual",
                            customMarketHours: {
                              ...hours,
                              days: event.target.checked
                                ? [...hours.days, day]
                                : hours.days.filter((item) => item !== day),
                            },
                          })
                        }
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {!settings.customMarketHours && (
                  <button
                    type="button"
                    className={`${button} w-fit`}
                    onClick={() => patch({ calendarMode: "manual", customMarketHours: hours })}
                  >
                    {tx("تأیید این ساعات بازار", "Use these market hours")}
                  </button>
                )}
              </div>
            )}
            {settings.customMarketHours && (
              <>
                {(settings.extraHours ?? []).map((item, index) => {
                  const modify = (value: Partial<typeof item>) =>
                    patch({
                      calendarMode: "manual",
                      extraHours: settings.extraHours!.map((h, i) => (index === i ? { ...h, ...value } : h)),
                    });
                  return (
                    <div className="my-2 flex flex-wrap items-center gap-2 text-xs" key={index}>
                      {item.timezone}
                      <input type="time" value={item.start} onChange={(e) => modify({ start: e.target.value })} />
                      <input type="time" value={item.end} onChange={(e) => modify({ end: e.target.value })} />
                      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, i) => (
                        <label key={d}>
                          <input
                            type="checkbox"
                            checked={item.days.includes(i)}
                            onChange={(e) =>
                              modify({
                                days: e.target.checked ? [...item.days, i] : item.days.filter((day) => day !== i),
                              })
                            }
                          />
                          {d}
                        </label>
                      ))}
                      <button
                        className={button}
                        onClick={() =>
                          patch({
                            calendarMode: "manual",
                            extraHours: settings.extraHours!.filter((_, i) => i !== index),
                          })
                        }
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
                <button
                  className={button}
                  onClick={() => patch({ calendarMode: "manual", extraHours: [...(settings.extraHours ?? []), hours] })}
                >
                  {tx("بازهٔ معاملاتی دیگر", "Add trading interval")}
                </button>
              </>
            )}
            {closures.map((closure, index) => (
              <div key={index} className="mb-2 grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
                {(["from", "to"] as const).map((key) => (
                  <Field key={key} label={key === "from" ? tx("از UTC", "From UTC") : tx("تا UTC", "To UTC")}>
                    <input
                      type="datetime-local"
                      dir="ltr"
                      className={field}
                      value={closure[key].slice(0, 16)}
                      onChange={(event) => {
                        const time = event.target.value;
                        patch({
                          marketClosures: closures.map((item, i) =>
                            i === index ? { ...item, [key]: time ? `${time}:00Z` : "" } : item,
                          ),
                        });
                      }}
                    />
                  </Field>
                ))}
                <button
                  type="button"
                  className={button}
                  aria-label={tx("حذف تعطیلی", "Remove closure")}
                  onClick={() => patch({ marketClosures: closures.filter((_, i) => i !== index) })}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className={button}
              disabled={closures.length >= 40}
              onClick={() => patch({ marketClosures: [...closures, { from: "", to: "" }] })}
            >
              <Plus size={14} />
              {tx("افزودن تعطیلی", "Add closure")}
            </button>
          </details>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={!!evaluation}
              onChange={(event) => patch({ outOfSample: event.target.checked ? { startDate: "", endDate: "" } : null })}
            />
            {tx("دورهٔ ارزیابی خارج از نمونه", "Add an out-of-sample period")}
          </label>
          {evaluation && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tx("شروع ارزیابی UTC", "Evaluation start (UTC)")}>
                <input
                  type="date"
                  dir="ltr"
                  className={field}
                  value={evaluation.startDate}
                  onChange={(event) => patch({ outOfSample: { ...evaluation, startDate: event.target.value } })}
                />
              </Field>
              <Field label={tx("پایان ارزیابی UTC", "Evaluation end (UTC)")}>
                <input
                  type="date"
                  dir="ltr"
                  className={field}
                  value={evaluation.endDate}
                  onChange={(event) => patch({ outOfSample: { ...evaluation, endDate: event.target.value } })}
                />
              </Field>
              <p className={`${muted} sm:col-span-2`}>
                {tx(
                  "بازهٔ جداگانه پس از بازهٔ اصلی، با همان قوانین و سرمایهٔ اولیه.",
                  "A separate period after the main range, using the same rules and starting capital.",
                )}
              </p>
            </div>
          )}
          {allowValidation&&<label className="block text-sm">
            <input
              type="checkbox"
              checked={!!settings.validation}
              onChange={(e) => patch({ validation: e.target.checked })}
            />{" "}
            {tx("ارزیابی پایداری و هزینه‌ها", "Run stability and cost stress tests")}
          </label>}
        </>
      )}
    </div>
  );
}

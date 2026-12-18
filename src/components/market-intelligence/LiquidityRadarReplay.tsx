"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import type { LiquidityEvent } from "@/lib/market-intelligence/liquidity-observation";
import { liquidityTime } from "@/lib/market-intelligence/liquidity-radar";
import { activeControl, control, muted, numeric, useMarketLanguage } from "./shared";

export type GuidePhase = "ready" | "playing" | "paused" | "event" | "complete" | "skipped";

export function ReplayGuide({ phase, event, hasNext, play, pause, skip, restart }: {
  phase: GuidePhase; event?: LiquidityEvent; hasNext: boolean; play: () => void; pause: () => void; skip: () => void; restart: () => void;
}) {
  const { tr } = useMarketLanguage();
  const primary = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (moveFocus.current) primary.current?.focus();
    moveFocus.current = false;
  }, [phase]);
  function changeGuide(action: () => void) {
    moveFocus.current = true;
    action();
  }
  if (phase === "skipped") return <button ref={primary} type="button" className={control + " w-fit"} onClick={() => changeGuide(restart)}>{tr("Replay guide", "بازپخش راهنما")}</button>;
  const messages = {
    ready: tr("Play the example to see the replay pause when it finds a change.", "نمونه را پخش کنید تا بازپخش هنگام شناسایی تغییر مکث کند."),
    playing: tr("Playing to the next flagged change…", "پخش تا تغییر قابل‌توجه بعدی…"),
    paused: tr("Guide paused. Continue from this point or replay the guide.", "راهنما مکث کرده است. از همین نقطه ادامه دهید یا راهنما را دوباره پخش کنید."),
    event: hasNext ? tr("The dot marks this event on the chart. Choose Next event to compare another change.", "نقطه، این رخداد را روی نمودار نشان می‌دهد. برای مقایسهٔ تغییری دیگر، رخداد بعدی را انتخاب کنید.")
      : tr("The dot marks this event on the chart. You can keep exploring the replay.", "نقطه، این رخداد را روی نمودار نشان می‌دهد. می‌توانید بازپخش را بیشتر بررسی کنید."),
    complete: tr("No more flagged changes in this example. Try another scenario or explore the chart.", "تغییر قابل‌توجه دیگری در این نمونه نیست. سناریوی دیگری را امتحان کنید یا نمودار را بررسی کنید."),
  };
  const canContinue = phase === "paused" || (phase === "event" && hasNext);
  const canRestart = phase === "complete" || (phase === "event" && !hasNext);
  return <aside aria-label={tr("Example guide", "راهنمای نمونه")} className="min-w-0 space-y-2 rounded-lg bg-[var(--mi-soft)] px-3 py-2.5">
    <h3 className="text-xs font-semibold">{tr("Example guide", "راهنمای نمونه")}</h3>
    <p className={`text-xs leading-5 ${muted}`} aria-live="polite">{messages[phase]}</p>
    {phase === "event" && event && event.after !== event.before && <EventQuestion key={event.id} event={event} />}
    <div className="flex flex-wrap gap-2">
      <button ref={primary} type="button" className={control + " " + activeControl} onClick={phase === "playing" ? pause : canRestart ? restart : play}>
        {phase === "playing" ? <><Pause size={14} aria-hidden="true" />{tr("Pause guide", "مکث راهنما")}</>
          : canRestart ? tr("Replay guide", "بازپخش راهنما")
          : <><Play size={14} aria-hidden="true" />{canContinue ? tr("Continue guide", "ادامهٔ راهنما") : tr("Play the example", "پخش نمونه")}</>}
      </button>
      {canContinue && <button type="button" className={control} onClick={() => changeGuide(restart)}>{tr("Replay guide", "بازپخش راهنما")}</button>}
      <button type="button" className={control} onClick={() => changeGuide(skip)}>{tr("Skip guide", "رد کردن راهنما")}</button>
    </div>
  </aside>;
}

function EventQuestion({ event }: { event: LiquidityEvent }) {
  const { tr } = useMarketLanguage();
  const [answer, setAnswer] = useState<string>();
  const book = event.kind === "imbalance";
  const topic = event.kind === "spread" ? tr("the spread", "اسپرد")
    : event.side === "bid" ? tr("displayed buy depth", "عمق نمایش‌داده‌شدهٔ خرید") : tr("displayed sell depth", "عمق نمایش‌داده‌شدهٔ فروش");
  const question = book ? tr("Which side gained a share of displayed size?", "سهم کدام سمت از حجم نمایش‌داده‌شده بیشتر شد؟")
    : tr(`What happened to ${topic}?`, `${topic} چه تغییری کرد؟`);
  const choices = book ? [tr("Buy side", "سمت خرید"), tr("Sell side", "سمت فروش"), tr("Neither side", "هیچ‌کدام")]
    : [tr("It increased", "بیشتر شد"), tr("It decreased", "کمتر شد"), tr("It stayed the same", "ثابت ماند")];
  const correct = choices[event.after > event.before ? 0 : 1];
  const explanation = book
    ? tr(event.after > event.before ? "The balance shifted toward the buy side compared with the previous snapshot." : "The balance shifted toward the sell side compared with the previous snapshot.",
      event.after > event.before ? "تعادل حجم نسبت به نمای قبلی به سمت خرید تغییر کرد." : "تعادل حجم نسبت به نمای قبلی به سمت فروش تغییر کرد.")
    : tr(event.after > event.before ? `The previous snapshot showed a lower value for ${topic}.` : `The previous snapshot showed a higher value for ${topic}.`,
      event.after > event.before ? `در نمای قبلی مقدار ${topic} کمتر بود.` : `در نمای قبلی مقدار ${topic} بیشتر بود.`);
  return <details className="text-xs">
    <summary className="cursor-pointer py-1 font-semibold text-[var(--mi-accent)]">{tr("Check your understanding (optional)", "دانسته‌های خود را بسنجید (اختیاری)")}</summary>
    <fieldset className="space-y-1.5 py-1">
      <legend className="font-medium">{question}</legend>
      <div className="flex flex-wrap gap-1.5">{choices.map(choice => <button key={choice} type="button" aria-pressed={choice === answer} className={control + (choice === answer ? " " + activeControl : "")} onClick={() => setAnswer(choice)}>{choice}</button>)}</div>
      {answer && <p role="status" className={`leading-5 ${muted}`}>{answer === correct ? tr("Correct.", "درست است.") : tr("Review the change.", "تغییر را مرور کنید.")} {explanation}</p>}
    </fieldset>
  </details>;
}

export function ReplayControls({ step, total, time, playing, speed, changeSpeed, toggle, seek, previous, next }: {
  step: number; total: number; time: number; playing: boolean; speed: number; changeSpeed: (value: number) => void;
  toggle: () => void; seek: (value: number) => void; previous?: () => void; next?: () => void;
}) {
  const { tr } = useMarketLanguage();
  const playLabel = playing ? tr("Pause replay", "مکث بازپخش") : tr("Play replay", "پخش بازپخش");
  return <div role="group" aria-label={tr("Replay controls", "کنترل بازپخش")} className="space-y-2 border-b border-[var(--mi-border)] px-3 py-2">
    <div className="flex flex-wrap items-center gap-1.5">
      <button type="button" className={control + " " + activeControl} aria-label={playLabel} onClick={toggle}>
        {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}{playing ? tr("Pause", "مکث") : tr("Play", "پخش")}
      </button>
      <button type="button" className={control} aria-label={tr("Previous event", "رخداد قبلی")} onClick={previous} disabled={!previous}>
        <SkipBack size={14} aria-hidden="true" />{tr("Previous event", "رخداد قبلی")}
      </button>
      <button type="button" className={control} onClick={next} disabled={!next}>
        {tr("Next event", "رخداد بعدی")}<SkipForward size={14} aria-hidden="true" />
      </button>
      <output aria-live="off" className={`ms-auto whitespace-nowrap text-xs ${numeric} ${muted}`}>{step + 1} / {total}</output>
    </div>
    <div className="grid items-start gap-x-3 sm:grid-cols-[minmax(0,1fr)_auto]">
      <input type="range" dir="ltr" aria-label={tr("Replay progress", "پیشرفت بازپخش")} aria-valuetext={`${step + 1} / ${total} · ${liquidityTime(time)}`}
        className="block h-7 min-w-0 w-full accent-[var(--mi-accent)]" min={0} max={total - 1} value={step} onChange={event => seek(Number(event.target.value))} />
      <details className="text-xs">
        <summary className={`w-fit cursor-pointer py-1.5 font-semibold ${muted}`}>{tr("Replay options", "تنظیمات بازپخش")}</summary>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <button className={control} type="button" aria-label={tr("Restart replay", "شروع از ابتدا")} onClick={() => seek(0)}><RotateCcw size={15} aria-hidden="true" /></button>
          <button className={control} type="button" aria-label={tr("Step backward", "گام به عقب")} disabled={step === 0} onClick={() => seek(step - 1)}><SkipBack size={15} aria-hidden="true" /></button>
          <button className={control} type="button" aria-label={tr("Step forward", "گام به جلو")} disabled={step === total - 1} onClick={() => seek(step + 1)}><SkipForward size={15} aria-hidden="true" /></button>
          <span className={`ms-1 ${muted}`}>{tr("Speed", "سرعت")}</span>
          {[1, 2, 5].map(value => <button key={value} type="button" className={control + (speed === value ? " " + activeControl : "")} aria-pressed={speed === value} onClick={() => changeSpeed(value)}>{value}×</button>)}
        </div>
      </details>
    </div>
  </div>;
}

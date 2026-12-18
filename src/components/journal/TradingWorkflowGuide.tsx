"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, GraduationCap, Lightbulb, X } from "lucide-react";
import { cn } from "@/lib/utils";

const lessons = [
  {
    title: "Set up a playbook",
    lead: "A playbook records the rules for one strategy. Start here to write your own, or skip to step 2 to create one with AI.",
    actions: [
      <>
        Select <strong>Create Playbook</strong>. Under Strategy Basics, name the setup and choose the market,
        symbols, timeframes and direction. Select Continue.
      </>,
      <>
        In <strong>Trading Rules</strong>, open a group or select Expand All. Choose a category and select Add
        Rule. Write one condition you can check, such as “The signal candle has closed.” Add at least one
        rule.
      </>,
      <>
        In <strong>Risk &amp; Checklists</strong>, enter your limits. Link any templates you already use. You
        can return to Edit Playbook after creating a template in step 3.
      </>,
      <>
        In Review &amp; Save, check the numbers and select Active strategy. Select{" "}
        <strong>Save Playbook</strong> and reopen it from the list to verify the rules.
      </>,
    ],
    tip: "If you saved a draft, reopen it and finish Review & Save. If you created the playbook manually, continue with step 3.",
    href: "/journal/playbooks/new",
    link: "Create Playbook",
  },
  {
    title: "Create with AI",
    lead: "Use this optional route to turn a written strategy into rules and a suggested checklist. You can write in English or Persian.",
    actions: [
      <>
        Select <strong>Create with AI</strong>. Describe the symbol, timeframe, direction, entry trigger, exit
        rules, position size and trading hours. Leave out account details and passwords.
      </>,
      <>
        Check your remaining analyses and select <strong>Analyze strategy</strong>. If the app asks a
        question, answer it and select Apply answers.
      </>,
      <>
        Compare the review with your instructions. Verify the units, time zone and direction. A 3.00 Price
        Distance is a change in price. A risk/reward ratio of <strong>1:2</strong> means the target distance
        is twice the stop distance for the same position.
      </>,
      <>
        Edit the suggested questions and their importance. Select “Create and link this checklist when I save”
        and name it, or choose Link existing checklists. Select <strong>Save as New Playbook</strong>.
      </>,
    ],
    example:
      "For a simulated test on XAUUSD M5, buy at the next open after EMA 9 crosses above EMA 21 at candle close. Use a stop distance of 3 price units, a target distance of 6 price units and a fixed size of 0.1 lots. Allow one open position. Enter only from 08:00 to 16:00 London time.",
    tip: "Open the saved playbook and check Strategy Rules and Linked Checklists. If the suggested checklist is already linked, skip step 3.",
    href: "/journal/playbooks/ai",
    link: "Create with AI",
  },
  {
    title: "Link a checklist",
    lead: "A template holds reusable questions. Each time you run it, Inguardy records a separate set of answers.",
    actions: [
      <>
        Open Checklists and select <strong>My Templates</strong>. Use Customize on a System Template to make a
        personal copy, or choose Create Checklist to start from scratch.
      </>,
      <>
        Add a question and set its expected answer. For “Am I chasing the market?” choose No. Mark a rule{" "}
        <strong>Required</strong> if it needs an answer, or Critical if a mismatch should trigger a warning.
      </>,
      <>
        Save the template. Open your playbook, select Edit Playbook and go to Risk &amp; Checklists. Find the
        template under <strong>Linked Checklists</strong>. If two names match, look for My Template or System
        Template.
      </>,
      <>
        Choose <strong>Before Trade</strong> for entry questions, During Trade for management or After Trade
        for review. Finish Review &amp; Save and verify the link on the playbook.
      </>,
    ],
    tip: "Only Before Trade questions belong in the pre-trade check. Look for the other stages on the linked trade.",
    href: "/journal/checklists?tab=templates",
    link: "Open My Templates",
  },
  {
    title: "Run an AI backtest",
    lead: "This optional step tests a saved set of rules against historical data. You can go directly to step 5 to journal a decision.",
    actions: [
      <>
        Open the active playbook and select <strong>Run Backtest</strong>. When Rules loaded appears, check
        the symbol, timeframe and conditions against the saved version.
      </>,
      <>
        Select <strong>Inguardy Market Data</strong> for a supported market. No MT5 connection is needed for
        this source. Choose dates within the available history.
      </>,
      <>
        Open <strong>Advanced settings</strong> to review spread, commission and other costs. A zero value
        excludes that cost. Confirm the rules, period and assumptions, then select Run backtest.
      </>,
      <>
        Review the result and data quality. Return to the playbook and open <strong>Versions</strong> to find
        the linked simulation. Use Backtests to compare it with journal results.
      </>,
    ],
    tip: "If the strategy is Descriptive only, use Edit with AI to clarify the missing conditions. Save as New Version and test that version. Simulated trades stay separate from your journal.",
    href: "/journal/playbooks",
    link: "Choose a playbook",
  },
  {
    title: "Run a pre-trade check",
    lead: "Record the decision before entry so the journal can distinguish a pre-trade check from a retrospective review.",
    actions: [
      <>
        On the active playbook, select <strong>Start Pre-Trade Check</strong>. Check the account, symbol,
        direction, timeframe and session. Check which templates are already linked before adding another one.
      </>,
      <>
        Start the check. Answer Yes or No according to what happened. Use <strong>N/A</strong> only when the
        question does not apply and the option is available.
      </>,
      <>
        If Critical Rule Failed appears, select <strong>Review Failed Rules</strong>. Check the expected
        answer and record your decision reason. Keep the original answer if it accurately describes the
        situation.
      </>,
      <>
        Select <strong>Save Check</strong> before entry. If you skip the setup, select Record Skipped Trade.
        To log a manual trade, select Continue to Trade Journal. For an imported trade, keep the saved check
        for matching in step 6.
      </>,
    ],
    tip: "To pause, select Save as Draft. Under Drafts, choose Resume to continue or Delete Draft to permanently discard the draft and its answers. History contains saved decisions.",
    href: "/journal/checklists/run",
    link: "Start Pre-Trade Check",
  },
  {
    title: "Record or match a trade",
    lead: "Use one journal entry for each execution. First check whether your broker or an import has already added the trade.",
    actions: [
      <>
        For a <strong>manual trade</strong>, continue from your saved check. You can also open Add or import
        trades, select New Trade and choose the saved pre-trade check.
      </>,
      <>
        Verify the prefilled symbol, direction, timeframe and any planned lot size. Enter the actual entry
        time, price, size and <strong>risk amount</strong>. For a closed trade, include the exit time, exit
        price and net result. Select Save Trade.
      </>,
      <>
        For an <strong>imported trade</strong>, skip manual entry. Open the existing trade and find Strategy
        &amp; Discipline. Select a matching check, compare the account, symbol, direction and times, then
        select Confirm link.
      </>,
      <>
        Open the trade again. Verify the playbook name, <strong>strategy version</strong>, time of the check
        and decision reason.
      </>,
    ],
    tip: "If a check is missing, look in Drafts for unfinished checks and History for saved ones. A check already linked to a trade cannot be reused.",
    href: "/journal",
    link: "Open Trades",
  },
  {
    title: "Review the trade",
    lead: "Use Trade Details to compare what you planned with what you recorded, even when the trade was profitable.",
    actions: [
      <>
        Open the trade in Trades. In <strong>Strategy &amp; Discipline</strong>, check the strategy version
        and timing. A check saved after entry is a Retrospective Review.
      </>,
      <>
        Expand the rules and review each mismatch. Complete any During Trade or After Trade checklist. In{" "}
        <strong>Psychology Review</strong>, record what affected your decisions and save your review.
      </>,
      <>
        Compare Completion Rate with <strong>Compliance Rate</strong>. If all 10 questions have Yes or No
        answers and 9 match, completion is 100% and compliance is 90%. N/A and unanswered questions are
        excluded from compliance.
      </>,
      <>
        For a closed trade, verify the net result and the <strong>initial risk amount</strong>. A net gain of
        $20 on $10 of recorded risk is +2R. A missing or zero risk amount leaves realized R unavailable.
      </>,
    ],
    tip: "A critical failure can appear alongside high compliance. If you revise the strategy, compare versions in the playbook. The earlier trade keeps the rules and answers recorded for it.",
    href: "/journal",
    link: "Choose a trade",
  },
  {
    title: "Complete Daily Journal",
    lead: "Use one dated entry to connect your morning plan with the decisions you made during the session.",
    actions: [
      <>
        Select the date and account. In <strong>Morning Plan</strong>, choose the Main Playbook and record
        Today’s Focus, Max Trades Allowed and Max Daily Loss. Select Save.
      </>,
      <>
        At the end of the session, check <strong>Linked Trades</strong>. Use Open Review on each trade that
        still needs answers or a review.
      </>,
      <>
        In Daily Psychology, record focus, confidence and stress. Complete the{" "}
        <strong>Daily Discipline Checklist</strong> using the day’s actual decisions.
      </>,
      <>
        In End of Day Review, write one thing that went well and one change for tomorrow. Select Save, then{" "}
        <strong>Complete Day</strong>.
      </>,
    ],
    tip: "If Complete Day is blocked, follow the missing review prompts. Save the changes on each trade, return to the same date and try again.",
    href: "/dashboard/daily-journal",
    link: "Open Daily Journal",
  },
  {
    title: "Review your week",
    lead: "Use Trading Discipline to choose one behavior to check during your next session.",
    actions: [
      <>
        Open the full report. Filter by account, playbook and entry dates in UTC. Check{" "}
        <strong>coverage</strong> first to see how much of the journal has review evidence.
      </>,
      <>
        In <strong>Discipline</strong>, open a frequently missed rule and inspect the related trades. In
        Performance, compare similar sessions and symbols. Use Versions on a playbook to separate rule
        changes.
      </>,
      <>
        If your plan includes AI Coach, select <strong>Analyze discipline</strong>. With fewer than 10
        reviewed trades, the coach shows only the recorded evidence.
      </>,
      <>
        In Weekly Report, select a day in the week and choose <strong>Generate &amp; save</strong>. Take one
        specific change into your next Morning Plan.
      </>,
    ],
    tip: "For example, if you often save checks after entry, add “Save the check before entry” to tomorrow’s focus. Next week, compare Pre-Trade Completion over the same number of sessions.",
    href: "/journal/analytics/discipline",
    link: "View Full Report",
  },
];

function firstLesson(path: string, activeTab: number) {
  if (path === "/journal/playbooks/ai") return 1;
  if (path === "/journal/checklists/run") return 4;
  if (activeTab === 2 && /^\/journal\/[^/]+\/?$/.test(path)) return 6;
  return [0, 2, 5, 7][activeTab] ?? 0;
}

export function TradingWorkflowGuide({ initialStep }: { initialStep: number }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [step, setStep] = useState(() => firstLesson(pathname, initialStep));
  const toggle = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const id = useId();
  const lesson = lessons[step];
  useEffect(() => {
    function openFromLink() {
      if (location.hash === "#workflow-guide") {
        setOpen(true);
        toggle.current?.scrollIntoView({ block: "start" });
      }
    }
    openFromLink();
    window.addEventListener("hashchange", openFromLink);
    return () => window.removeEventListener("hashchange", openFromLink);
  }, []);
  function moveTo(next: number) {
    setStep(next);
    if (heading.current && heading.current.getBoundingClientRect().top < 85) {
      heading.current.scrollIntoView({ block: "start" });
    }
  }
  const close = () => {
    setOpen(false);
    toggle.current?.focus();
  };
  return (
    <>
      <button
        id="workflow-guide"
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        lang="en"
        dir="ltr"
        className="ms-auto scroll-mt-24 inline-flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50 @min-[46rem]:w-auto dark:text-blue-300 dark:hover:bg-blue-500/10"
      >
        <GraduationCap size={18} />
        Step-by-step guide
        <ChevronDown size={15} className={cn("transition-transform", open && "rotate-180")} />
      </button>
      <section
        id={id}
        hidden={!open}
        lang="en"
        dir="ltr"
        aria-labelledby={id + "-heading"}
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
        className="min-w-0 basis-full border-t border-slate-200 pt-4 text-start text-slate-900 dark:border-slate-700 dark:text-slate-100"
      >
        {open && (
          <>
            <div className="mb-4 flex items-center gap-2 px-1">
              <h2 id={id + "-heading"} className="me-auto text-base font-semibold">
                From your first playbook to your weekly review
              </h2>
              <button type="button" onClick={close} aria-label="Close guide" className="rounded-md p-2">
                <X size={17} />
              </button>
            </div>
            <div className="grid gap-3 lg:grid-cols-[15rem_minmax(0,1fr)]">
              <div className="hidden space-y-1 lg:block">
                {lessons.map((item, index) => (
                  <button
                    type="button"
                    key={item.title}
                    aria-pressed={step === index}
                    onClick={() => moveTo(index)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg p-2 text-start text-sm font-medium",
                      step === index
                        ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
                        : "hover:bg-slate-100 dark:hover:bg-slate-800",
                    )}
                  >
                    <span className="grid size-6 shrink-0 place-items-center rounded-full border border-current text-xs">
                      {index + 1}
                    </span>
                    {item.title}
                  </button>
                ))}
              </div>
              <select
                value={step}
                onChange={(e) => moveTo(Number(e.target.value))}
                aria-label="Choose a step"
                className="w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-sm lg:hidden dark:border-slate-600 dark:bg-slate-900"
              >
                {lessons.map((item, index) => (
                  <option key={item.title} value={index}>
                    {index + 1} · {item.title}
                  </option>
                ))}
              </select>
              <div className="min-w-0 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
                <div ref={heading} className="scroll-mt-24" aria-live="polite" aria-atomic="true">
                  <p className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                    Step {step + 1} of {lessons.length}
                  </p>
                  <h3 className="mt-1 font-semibold">{lesson.title}</h3>
                </div>
                <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">{lesson.lead}</p>
                {lesson.example && (
                  <details className="mt-3 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm dark:border-blue-800 dark:bg-slate-900">
                    <summary className="cursor-pointer font-semibold text-blue-700 dark:text-blue-300">
                      Example prompt for a simulation
                    </summary>
                    <p className="mt-2 select-text leading-6">{lesson.example}</p>
                  </details>
                )}
                <ol className="mt-3 list-decimal space-y-2 ps-5 text-sm leading-6 marker:font-semibold marker:text-blue-700 dark:marker:text-blue-300">
                  {lesson.actions.map((action, index) => (
                    <li key={index} className="ps-1">
                      {action}
                    </li>
                  ))}
                </ol>
                <p className="mt-4 flex items-start gap-2 rounded-lg bg-white px-3 py-2 text-sm leading-6 text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                  <Lightbulb className="mt-1 shrink-0 text-amber-600 dark:text-amber-400" size={17} />
                  {lesson.tip}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3 text-sm font-semibold dark:border-slate-700">
                  <Link
                    href={lesson.href}
                    onClick={close}
                    className="me-auto text-blue-700 underline underline-offset-4 dark:text-blue-300"
                  >
                    {lesson.link}
                  </Link>
                  <button
                    type="button"
                    disabled={step === 0}
                    onClick={() => moveTo(step - 1)}
                    className="px-1 py-2 disabled:opacity-40"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => (step === lessons.length - 1 ? close() : moveTo(step + 1))}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-white hover:bg-blue-700"
                  >
                    {step === lessons.length - 1 ? "Done" : "Next"}
                    {step < lessons.length - 1 && <ArrowRight size={15} />}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}

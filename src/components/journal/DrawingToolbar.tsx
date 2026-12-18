"use client";

import { useState, type ReactNode, type RefObject } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight, Eye, EyeOff, ListTree, Lock, Magnet, Pencil, Ruler, Trash2, Unlock, ZoomIn, ZoomOut } from "lucide-react";
import type { DrawingTool } from "@/lib/chart-analysis";

type Choice = DrawingTool | "cursor";
type Group = { label: string; fa: string; tools: DrawingTool[] };
const groups: Group[] = [
  { label: "Lines", fa: "خطوط", tools: ["trend","ray","extended","horizontal","horizontalRay","vertical","cross","channel"] },
  { label: "Fibonacci tools", fa: "فیبوناچی", tools: ["fib","fibExtension","fibTime"] },
  { label: "Patterns", fa: "الگوها", tools: ["xabcd","abcd","headShoulders","impulse","correction"] },
  { label: "Projection and measurement", fa: "موقعیت و اندازه‌گیری", tools: ["long","short","priceRange","dateRange","ruler"] },
  { label: "Brush and shapes", fa: "قلم و شکل‌ها", tools: ["brush","marker","arrow","rectangle","ellipse","triangle"] },
  { label: "Text and notes", fa: "متن و یادداشت", tools: ["text","callout","priceLabel"] },
];
const names: Record<Choice, [string, string]> = {
  cursor:["Crosshair / select","نشانگر و انتخاب"], trend:["Trend line","خط روند"], ray:["Ray","نیم‌خط"],
  extended:["Extended line","خط ممتد"], horizontal:["Horizontal line","خط افقی"], horizontalRay:["Horizontal ray","نیم‌خط افقی"],
  vertical:["Vertical line","خط عمودی"], cross:["Cross line","خط متقاطع"], channel:["Parallel channel","کانال موازی"],
  fib:["Fibonacci retracement","فیبوناچی اصلاحی"], fibExtension:["Trend-based Fib extension","فیبوناچی گسترشی سه‌نقطه‌ای"],
  fibTime:["Fib time zone","فیبوناچی زمانی"], xabcd:["XABCD pattern","الگوی XABCD"], abcd:["ABCD pattern","الگوی ABCD"],
  headShoulders:["Head and shoulders","سر و شانه"], impulse:["Elliott impulse wave","موج جنبشی الیوت"],
  correction:["Elliott correction wave","موج اصلاحی الیوت"], long:["Long position","موقعیت خرید"], short:["Short position","موقعیت فروش"],
  priceRange:["Price range","دامنهٔ قیمت"], dateRange:["Date range","بازهٔ زمانی"], ruler:["Measure price / time","اندازه‌گیری قیمت و زمان"],
  brush:["Brush","قلم"], marker:["Highlighter","ماژیک"], arrow:["Arrow","پیکان"], rectangle:["Rectangle","مستطیل"],
  ellipse:["Ellipse","بیضی"], triangle:["Triangle","مثلث"], text:["Text","متن"], callout:["Callout","یادداشت اشاره‌دار"],
  priceLabel:["Price label","برچسب قیمت"], symbol:["Icons","نشانه‌ها"],
};
export const SHORTCUTS: Record<string, DrawingTool> = { t:"trend", h:"horizontal", v:"vertical", c:"channel", f:"fib", r:"rectangle", b:"brush", n:"text", m:"ruler" };
export const toolName = (id: Choice, language: "en"|"fa") => names[id][language === "fa" ? 1 : 0];

const paths: Record<Choice, string> = {
  cursor:"M12 1v8m0 6v8M1 12h8m6 0h8",
  trend:"M5 19 19 5M5 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0M23 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  ray:"M6 18 23 3M6 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0", extended:"M1 22 23 2M5 14l4 4m6-12 4 4",
  horizontal:"M1 12h22", horizontalRay:"M6 12h17M6 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0", vertical:"M12 1v22", cross:"M9 1v22M1 15h22",
  channel:"M2 13 22 3M2 21 22 11M6 15l4-2m4-2 4-2",
  fib:"M1 3h22M1 8h17M1 13h22M6 18h17M1 23h22M22 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0M6 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  fibExtension:"M1 21 8 9l6 8 8-14M13 3h10M13 8h10M17 13h6", fibTime:"M2 2v20M5 2v20M10 2v20M18 2v20",
  xabcd:"M3 5 7 19 17 4 21 19 3 5M3 5 17 4M7 19h14", abcd:"M2 4 8 19 15 6 22 21M2 4 15 6M8 19 22 21",
  headShoulders:"M1 21 5 10 8 16 12 2 16 16 19 10 23 21M3 16h18", impulse:"M1 21 5 13 8 17 14 5 17 10 23 2",correction:"M1 4 8 18 15 9 23 21",
  long:"M8 4h15M8 9h11M8 14h15M8 20h11M3 18V5M1 8l2-3 2 3M8 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0M23 20a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  short:"M7 4h16M7 10h12M7 15h16M7 20h12M3 4v16M1 17l2 3 2-3",
  priceRange:"M4 2h16M4 22h16M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4", dateRange:"M2 3v18M22 3v18M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4",
  ruler:"M2 16 16 2l6 6L8 22zM6 12l3 3m1-7 2 2m2-6 3 3",
  brush:"M1 19c6 0 5-15 12-15 8 0-9 16-2 16 5 0 6-9 12-9", marker:"M6 16 17 2l5 4-11 14zM2 22h10",
  arrow:"M2 22 21 3M11 3h10v10", rectangle:"M2 4h20v16H2z", ellipse:"M22 12a10 8 0 1 1-20 0 10 8 0 1 1 20 0",
  triangle:"M12 2 1 21h22z", text:"M4 7V3h16v4M12 3v18M8 21h8", callout:"M2 3h20v13H10l-6 6v-6H2zM6 8h12M6 12h7",
  priceLabel:"M1 12l7-7h15v14H8zM7 12h1", symbol:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 9v1m8-1v1M7 14q5 7 10 0",
};
function Glyph({id}: {id: Choice}) {
  return <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.32" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={paths[id]}/>{id==="xabcd" && [[3,5],[7,19],[17,4],[21,19]].map(([x,y])=><circle key={x} cx={x} cy={y} r="1.8" className="fill-white dark:fill-[#131722]"/>)}
  </svg>;
}

type Props = {
  root: RefObject<HTMLDivElement | null>; language: "en"|"fa"; tool: Choice; disabled: boolean;
  select: (id: Choice, symbol?: string) => void; repeat: boolean; toggleRepeat: () => void;
  locked: boolean; lock: () => void; visible: boolean; hide: () => void; magnet: boolean; snap: () => void;
  objects: boolean; toggleObjects: () => void; zoom: (factor: number) => void;
  selected: boolean; hasDrawings: boolean; remove: () => void; clear: () => void;
};
export function DrawingToolbar(p: Props) {
  const tr = (en:string, fa:string) => p.language==="fa" ? fa : en;
  const [last,setLast] = useState<Record<string,DrawingTool>>({});
  const blocked = p.disabled || p.locked;
  const icon = { size: 22, strokeWidth: 1.45 };
  const base = "grid h-full w-9 shrink-0 place-items-center rounded-md hover:bg-black/[.055] aria-pressed:bg-black/[.08] focus-visible:outline-blue-500 disabled:opacity-35 dark:hover:bg-white/10 dark:aria-pressed:bg-white/15";
  const row = "group relative flex min-h-[30px] max-h-[40px] w-full flex-1 items-center justify-center";
  const divider = <span className="my-1 h-px w-8 shrink-0 bg-slate-200 dark:bg-slate-700"/>;
  function button(label:string, child:ReactNode, onClick:()=>void, active=false, disabled=false) {
    return <div className={row}><button type="button" aria-label={label} title={label} aria-pressed={active} disabled={disabled} className={base} onClick={onClick}>{child}</button></div>;
  }
  function flyout(content:ReactNode) {
    return <Menu.Portal container={p.root.current}>
      <Menu.Content side="right" sideOffset={8} align="start" collisionPadding={10} className="z-[80] max-h-[var(--radix-dropdown-menu-content-available-height)] max-w-[calc(100vw-75px)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5 text-[13px] text-[#161a25] shadow-xl dark:border-slate-700 dark:bg-[#1e222d] dark:text-slate-100">
        {content}
      </Menu.Content>
    </Menu.Portal>;
  }
  const symbols = ["☺","★","♥","✓","✕","⚑","↑","↓","⚡","●","◆","⚠"];
  const icons = toolName("symbol",p.language);
  return <aside aria-label="Drawing tools" className="flex w-[50px] shrink-0 flex-col items-center gap-0.5 overflow-y-auto overscroll-contain border-r border-slate-200 bg-white py-1 text-[#131722] [scrollbar-width:none] dark:border-slate-700 dark:bg-[#131722] dark:text-slate-100">
    {button(toolName("cursor",p.language), <Glyph id="cursor"/>,()=>p.select("cursor"),p.tool==="cursor")}
    {groups.map(group=>{
      const label=tr(group.label,group.fa);
      const current=p.tool!=="cursor" && group.tools.includes(p.tool) ? p.tool : last[group.label] ?? group.tools[0];
      const name=toolName(current,p.language);
      return <div className={row} key={group.label}>
        <button type="button" className={base} title={name} aria-label={name} aria-pressed={p.tool===current} disabled={blocked} onClick={()=>p.select(current)}><Glyph id={current}/></button>
        <Menu.Root modal={false} dir="ltr">
          <Menu.Trigger aria-label={label} title={label} disabled={blocked} className="absolute inset-y-0 right-0 grid w-3.5 place-items-center rounded-sm text-slate-400 hover:bg-slate-100 hover:text-slate-900 group-hover:text-current data-[state=open]:bg-blue-100 dark:hover:bg-slate-700 dark:data-[state=open]:bg-blue-900"><ChevronRight size={12}/></Menu.Trigger>
          {flyout(<div dir={p.language==="fa"?"rtl":"ltr"}>
            <Menu.Label className="px-3 py-2 text-[11px] font-semibold text-slate-500">{label}</Menu.Label>
            {group.tools.map(id=><Menu.Item key={id} onSelect={()=>{setLast({...last,[group.label]:id});p.select(id);}} className="flex cursor-pointer items-center gap-3 rounded px-2 py-2 outline-none data-[highlighted]:bg-slate-100 dark:data-[highlighted]:bg-white/10">
              <Glyph id={id}/><span className="min-w-32 flex-1">{toolName(id,p.language)}</span>
              {p.tool===id?<Check size={15} className="text-blue-500"/>:<span className="text-xs uppercase text-slate-400">{Object.keys(SHORTCUTS).find(key=>SHORTCUTS[key]===id)}</span>}
            </Menu.Item>)}
          </div>)}
        </Menu.Root>
      </div>;
    })}
    <div className={row}><Menu.Root modal={false}><Menu.Trigger title={icons} aria-label={icons} disabled={blocked} className={base} aria-pressed={p.tool==="symbol"}><Glyph id="symbol"/></Menu.Trigger>
      {flyout(<div className="grid grid-cols-4">{symbols.map(s=><Menu.Item key={s} onSelect={()=>p.select("symbol",s)} className="grid h-10 w-10 cursor-pointer place-items-center rounded text-xl outline-none data-[highlighted]:bg-blue-100 dark:data-[highlighted]:bg-blue-900">{s}</Menu.Item>)}</div>)}
    </Menu.Root></div>
    {divider}
    {button(toolName("ruler",p.language),<Ruler {...icon}/>,()=>p.select("ruler"),p.tool==="ruler",blocked)}
    {button(tr("Zoom in","بزرگ‌نمایی"),<ZoomIn {...icon}/>,()=>p.zoom(.65))}
    {button(tr("Zoom out","کوچک‌نمایی"),<ZoomOut {...icon}/>,()=>p.zoom(1/.65))}
    {divider}
    {button(tr("Magnet: snap to candle OHLC","آهنربا و چسبیدن به قیمت کندل"),<Magnet {...icon}/>,p.snap,p.magnet)}
    {button(tr("Stay in drawing mode","ادامهٔ رسم"),<><Pencil {...icon}/><Lock size={12} className="absolute bottom-1 right-2 bg-white dark:bg-[#131722]"/></>,p.toggleRepeat,p.repeat,blocked)}
    {button(tr("Lock drawings","قفل رسم‌ها"),p.locked?<Lock {...icon}/>:<Unlock {...icon}/>,p.lock,p.locked)}
    {button(tr("Hide drawings","مخفی کردن رسم‌ها"),p.visible?<Eye {...icon}/>:<EyeOff {...icon}/>,p.hide,!p.visible)}
    {button(tr("Object tree","فهرست رسم‌ها"),<ListTree {...icon}/>,p.toggleObjects,p.objects)}
    {divider}
    {button(p.selected?tr("Delete selected drawing","حذف رسم انتخابی"):tr("Remove all drawings","حذف همهٔ رسم‌ها"),<Trash2 {...icon}/>,p.selected?p.remove:p.clear,false,blocked||!p.hasDrawings)}
  </aside>;
}

"use client";
import Link from "next/link";
import {useState,useEffect,type FormEvent} from "react";
import {confirmations, type Setup} from "@/lib/pre-trade";
import {PickChart,type PendingChart} from "./PrivateScreenshots";
import {AIUsageIndicator, useAiAccess, refreshCredits} from "@/components/AIUsageIndicator";

const api="/api/journal/pre-trade";
const control="block w-full min-w-0 rounded-lg border border-slate-400/40 bg-white p-2 text-sm text-slate-900 dark:bg-slate-900 dark:text-slate-100";
const button="rounded-lg border border-cyan-600 px-4 py-2 text-sm font-semibold disabled:opacity-50";
type Results=Record<string,string|number|string[]|null>;
type Draft={id:string;tradeId:string|null;chartId:string|null;createdAt:string;setup:Setup;metrics:Results;coaching:Results|null};
type Item={id:string;name:string;currency?:string};
type History={accounts:Item[];books:Item[];drafts:Draft[];trades:{id:string;accountId:string;direction:string;symbol:string;createdAt:string}[]};
const fields=["symbol","entry","stop","target","size","balance","risk","strategy","timeframe","session","emotion","reason"];
const names:Record<string,string>={entry:"Entry Price",stop:"Stop Loss",target:"Take Profit",size:"Position Size (lots)",balance:"Account Balance",risk:"Planned Risk %",session:"Trading Session",emotion:"Current Emotion",reason:"Trade Reason",riskPercentage:"Risk Percentage",riskReward:"Risk/Reward",drawdownImpact:"Drawdown Impact (percentage points)",remainingDailyRisk:"Remaining Daily Risk before entry"};
const label=(k:string)=>names[k]??k.replace(/([A-Z])/g," $1").replace(/^./,s=>s.toUpperCase());

function ResultsGrid({data}:{data:Results}){
  return <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
    {Object.entries(data).map(([k,value])=><div key={k} className="min-w-0 rounded-lg bg-slate-400/10 p-3">
      <dt className="text-xs opacity-80">{label(k)}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{Array.isArray(value)?value.join(", ")||"None":value==null?"Insufficient Data":String(value)+(k==="riskPercentage"?"%":"")}</dd>
    </div>)}
  </dl>;
}

export function DraftHistory({tradeId,history,reload}:{tradeId?:string;history?:History;reload?:()=>void}){
  const [loaded,set]=useState<Draft[]>([]);
  const [error,fail]=useState("");
  useEffect(()=>{
    if(tradeId) fetch(api+"?tradeId="+encodeURIComponent(tradeId)).then(async r=>{
      if(r.ok) set((await r.json()).drafts);
    }).catch(()=>fail("Cannot load pre-trade reviews"));
  },[tradeId]);
  async function link(e:FormEvent<HTMLFormElement>,draftId:string){
    e.preventDefault();
    const target=new FormData(e.currentTarget).get("tradeId");
    try{
      const r=await fetch(api,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({draftId,tradeId:target})});
      if(!r.ok) throw Error();
      fail("");reload?.();
    }catch{fail("Could not link this trade. Check the account, symbol and direction.");}
  }
  const drafts=history?.drafts??loaded;
  if(!drafts.length&&!error) return null;
  return <section className="space-y-3">
    <h2 className="font-semibold">{tradeId?"Pre-trade reviews":"Saved drafts and reviews"}</h2>
    {error && <p role="alert">{error}</p>}
    {drafts.map(d=><details key={d.id} className="space-y-3 rounded-xl border border-slate-400/30 p-4">
      <summary className="cursor-pointer break-words">{d.setup.symbol} / {d.setup.direction} - {new Date(d.createdAt).toLocaleString()} {d.coaching?"(AI Coach)":""}</summary>
      <ResultsGrid data={Object.fromEntries(Object.entries(d.setup).filter(([key])=>!key.endsWith("Id")))}/>
      <ResultsGrid data={d.metrics}/>
      {d.coaching&&<ResultsGrid data={d.coaching}/>}
      {d.chartId&&<a className="text-cyan-600 underline" target="_blank" rel="noreferrer" href={"/api/journal/charts/"+d.chartId}>Open private chart</a>}
      {!d.tradeId&&<button type="button" className={button} onClick={async()=>{
        if(!window.confirm("Delete this draft and its private chart?")) return;
        const r=await fetch(api+"?id="+encodeURIComponent(d.id),{method:"DELETE"}).catch(()=>null);
        if(r?.ok) reload?.(); else fail("Draft could not be deleted.");
      }}>Delete draft</button>}
      {d.tradeId ? !tradeId&&<Link className="block underline" href={"/journal/"+d.tradeId}>View linked trade</Link> :
        <form onSubmit={e=>link(e,d.id)} className="flex flex-wrap gap-2">
          <select className={control} name="tradeId" required aria-label="Matching trade">
            <option value="">Select a matching trade registered after this draft</option>
            {history?.trades.filter(t=>t.symbol.toUpperCase()===d.setup.symbol && t.direction===d.setup.direction &&
              (!d.setup.accountId||t.accountId===d.setup.accountId) && t.createdAt>=d.createdAt).map(t=>
              <option value={t.id} key={t.id}>{t.symbol} {t.direction} / {history.accounts.find(a=>a.id===t.accountId)?.name} / {new Date(t.createdAt).toLocaleString()}</option>)}
          </select>
          <button className={button}>Link to trade</button>
        </form>}
    </details>)}
  </section>;
}

export function PreTrade({accountId}:{accountId?:string}){
  const [data,set]=useState<History>();
  const [chart,pick]=useState<PendingChart|null>(null);
  const [busy,wait]=useState(false);
  const canCoach=useAiAccess(false,"AI Coach");
  const [metrics,show]=useState<Results>();
  const [coaching,coach]=useState<Results>();
  const [message,say]=useState("");
  async function load(){
    try{const r=await fetch(api);if(!r.ok) throw Error(); set(await r.json());}
    catch{say("Could not load accounts or drafts.");}
  }
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const action=((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value || "calculate";
    const values=new FormData(e.currentTarget);
    const setup:Record<string,unknown>={checklist:values.getAll("checklist")};
    for(const [key,v] of values) if(key!=="checklist" && v)
      setup[key]=fields.slice(1,7).includes(key)?Number(v):String(v).trim();
    const form=new FormData();
    form.set("action",action);form.set("setup",JSON.stringify(setup));
    if(chart && action!=="calculate")form.set("file",chart.file);
    wait(true);say("");show(undefined);coach(undefined);
    try{
      const r=await fetch(api,{method:"POST",body:form});
      const result=await r.json();
      if(!r.ok) throw Error(result.error||result.message||"Review unavailable");
      show(result.metrics);coach(result.draft?.coaching);
      if(result.draft){say("Draft saved");await load();}
    }catch(err){say(err instanceof Error?err.message:"Review failed");}
    finally{wait(false);if(action==="coach")refreshCredits();}
  }
  return <details className="min-w-0 space-y-4 rounded-2xl border border-cyan-600/40 bg-white p-5 dark:bg-slate-900" onToggle={e=>{if(e.currentTarget.open)void load();}}>
    <summary className="cursor-pointer font-semibold text-cyan-700 dark:text-cyan-300">AI Pre-Trade Analysis</summary>
    <p className="text-sm">Review a setup without opening a trade. Educational only. No orders or profit guarantees. Estimates exclude fees and slippage. Leave balance blank to use available account data.</p>
    {data&&<form onSubmit={submit} onChange={()=>{show(undefined);coach(undefined);say("");}}>
      <fieldset className="space-y-4" disabled={busy}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="min-w-0 text-sm">Account<select name="accountId" className={control} defaultValue={accountId}>
            <option value="">Manual setup</option>{data.accounts.map(a=><option value={a.id} key={a.id}>{a.name} / {a.currency}</option>)}
          </select></label>
          <label className="min-w-0 text-sm">Buy / Sell<select name="direction" className={control}><option>BUY</option><option>SELL</option></select></label>
          <label className="min-w-0 text-sm">Playbook<select name="playbookId" className={control}><option value="">No playbook</option>
            {data.books.map(a=><option value={a.id} key={a.id}>{a.name}</option>)}</select></label>
          {fields.map((name,i)=><label className="min-w-0 text-sm" key={name}>{label(name)}
            <input className={control} name={name} type={i>0&&i<7?"number":"text"} step="any" min={0} required={!i}/>
          </label>)}
        </div>
        <h3 className="text-sm font-semibold">Pre-Trade Checklist</h3>
        <div className="flex flex-wrap gap-4">{confirmations.map(c=><label className="text-sm" key={c}><input name="checklist" type="checkbox" value={c}/> {c}</label>)}</div>
        <PickChart value={chart} onChange={pick} before/>
        <p className="text-xs">Charts stay in your journal. AI Coach reviews text and metrics only. AI analysis uses your existing AI Coach credits.</p>
        <div className="flex flex-wrap gap-2">
          <button className={button} value="calculate">Calculate risk</button>
          <button className={button} value="draft">Save draft</button>
          <button disabled={!canCoach} className={button+" bg-cyan-700 text-white"} value="coach">Analyze with AI and save</button>
        </div>
        <AIUsageIndicator feature="AI Coach"/>
      </fieldset>
    </form>}
    <p role="status">{busy?"Reviewing...":message}</p>
    {metrics&&<ResultsGrid data={metrics}/>}
    {coaching&&<ResultsGrid data={coaching}/>}
    <DraftHistory history={data} reload={load}/>
  </details>;
}

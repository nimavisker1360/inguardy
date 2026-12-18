"use client";
import {useEffect,useRef,useState} from "react";
import {toast} from "sonner";
import type {PrismaTradeDto} from "@/app/journal/_lib/journal-api";

export type PendingChart={file:File;type:string;notes:string};
const stages={BEFORE:"Before Trade",DURING:"During Trade",AFTER:"After Trade"};
const field="min-w-0 rounded-lg border border-slate-400/40 bg-transparent p-2 text-sm";
const button="rounded-lg border border-cyan-500/50 px-3 py-2 text-sm font-semibold disabled:opacity-50";

function Preview({url,label}:{url:string;label:string}){
  const dialog=useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" aria-label={"Fullscreen preview "+label} onClick={()=>dialog.current?.showModal()}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt={label} src={url} referrerPolicy="no-referrer" className="max-h-44 rounded-lg object-contain" />
    </button>
    <dialog ref={dialog} className="m-auto max-h-screen max-w-full bg-black p-3 text-white backdrop:bg-black/80">
      <button className={button} type="button" onClick={()=>dialog.current?.close()}>Close preview</button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt={label} src={url} referrerPolicy="no-referrer" className="max-h-[88dvh] max-w-full object-contain" />
    </dialog>
  </>;
}

export function PickChart({value,onChange,before=false}:{value:PendingChart|null;onChange:(v:PendingChart|null)=>void;before?:boolean}){
  const [url,preview]=useState("");
  useEffect(()=>{
    if(!value?.file){preview("");return;}
    const u=URL.createObjectURL(value.file);
    preview(u);
    return ()=>URL.revokeObjectURL(u);
  },[value?.file]);
  function choose(file?:File){
    if(!file) return;
    if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>8*1024*1024)
      return toast.error("Choose PNG, JPEG or WEBP up to 8 MB.");
    onChange({file,notes:"",type:"BEFORE"});
  }
  return <div tabIndex={0} onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();choose(e.clipboardData.files[0]);}}}
    onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();choose(e.dataTransfer.files[0]);}}
    className="my-3 grid min-w-0 gap-3 rounded-xl border border-dashed border-cyan-500/60 p-4 text-sm focus:ring-2 focus:ring-cyan-500">
    <label className="grid min-w-0 gap-2 font-medium">{before?"Chart Screenshot":"Upload Screenshot"}
      <input type="file" className="w-full min-w-0 text-xs file:me-2 file:rounded-lg file:bg-cyan-700 file:p-2 file:text-white"
        accept="image/png,image/jpeg,image/webp" onChange={e=>{choose(e.target.files?.[0]);e.target.value="";}}/>
    </label>
    <p className="text-xs opacity-80">Drop or paste here (Ctrl+V) / PNG, JPEG, WEBP / 8 MB max / Private, no AI credits</p>
    {value && <>
      {url && <Preview url={url} label="Selected screenshot"/>}
      {!before && <>
        <select aria-label="Trade stage" className={field} value={value.type} onChange={e=>onChange({...value,type:e.target.value})}>
          {Object.entries(stages).map(([key,name])=><option key={key} value={key}>{name}</option>)}
        </select>
        <textarea aria-label="Image Notes" className={field} maxLength={1000} placeholder="Image Notes" value={value.notes} onChange={e=>onChange({...value,notes:e.target.value})}/>
      </>}
      <button type="button" className={button} onClick={()=>onChange(null)}>Remove selection</button>
    </>}
  </div>;
}
export async function uploadChart(id:string,chart:PendingChart){
  const form=new FormData();
  form.set("file",chart.file);form.set("type",chart.type);form.set("notes",chart.notes);
  const r=await fetch("/api/journal/trades/"+encodeURIComponent(id)+"/screenshots",{method:"POST",body:form});
  const data=await r.json();
  if(!r.ok) throw Error(data.message || "Upload failed");
  return data.trade as PrismaTradeDto;
}

export function PrivateScreenshots({trade,onChange}:{trade:PrismaTradeDto;onChange:(trade:PrismaTradeDto)=>void}){
  const [vision,show]=useState(false);
  useEffect(()=>{
    if(trade.screenshots?.length)void fetch("/api/journal/charts/vision",{method:"HEAD"})
      .then(r=>show(r.ok)).catch(()=>show(false));
  },[trade.screenshots?.length]);
  const [chart,set]=useState<PendingChart|null>(null);
  const [busy,work]=useState(false);
  async function save(id?:string){
    if(busy || (id && !confirm("Delete this screenshot and its notes?"))) return;
    work(true);
    try{
      if(id){
        const r=await fetch("/api/trade-screenshots/"+encodeURIComponent(id),{method:"DELETE"});
        if(!r.ok) throw Error("Could not delete screenshot");
        onChange({...trade,screenshots:trade.screenshots?.filter(s=>s.id!==id)});
      }else if(chart){
        onChange(await uploadChart(trade.id,chart));
        set(null);
      }
    }catch(e){toast.error(e instanceof Error?e.message:"Could not update screenshot");}
    finally{work(false);}
  }
  return <section className="min-w-0 rounded-xl border border-slate-400/30 p-4">
    <h2 className="font-semibold">Trade screenshots</h2>
    <fieldset disabled={busy}>
      <PickChart value={chart} onChange={set}/>
      {chart && <button type="button" className={button} onClick={()=>save()}>Save screenshot</button>}
    </fieldset>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {trade.screenshots?.map(s=><figure key={s.id} className="grid min-w-0 gap-2 rounded-lg bg-slate-400/10 p-3">
        <Preview url={s.url} label={s.type}/>
        {vision&&s.url.startsWith("/api/journal/charts/")&&<VisionMock key={s.url} id={s.url.split("/").pop()!}/>}
        <figcaption className="break-words text-sm">{stages[s.type as keyof typeof stages]??s.type}<p>{s.notes}</p></figcaption>
        <button className={button} disabled={busy} type="button" onClick={()=>save(s.id)}>Delete screenshot</button>
      </figure>)}
    </div>
  </section>;
}

function VisionMock({id}:{id:string}){
  const [data,set]=useState<{quote:{credits:number;ready:boolean;model:string;reason:string};warning?:string;estimates?:{topic:string}[]}>();
  const [busy,wait]=useState(false);
  async function preview(confirm:boolean){
    wait(true);
    try{
      const r=await fetch("/api/journal/charts/vision",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ids:[id],action:confirm?"confirm-mock":"quote"})});
      if(!r.ok)throw Error();
      set(await r.json());
    }catch{toast.error("Chart preview unavailable");}finally{wait(false);}
  }
  return <div className="space-y-2 text-sm">
    {!data?<button className={button} type="button" disabled={busy} onClick={()=>preview(false)}>Preview analysis cost</button>:<>
      <p>{data.quote.model} · {data.quote.credits} credits if enabled · Mock costs 0</p>
      {!data.quote.ready?<p>{data.quote.reason}</p>:data.warning?<p>{data.warning}</p>:
        <button type="button" className={button} disabled={busy} onClick={()=>preview(true)}>Run local mock analysis</button>}
      {data.estimates&&<details><summary>Unverified topics</summary>{data.estimates.map(item=>item.topic).join(" · ")}</details>}
    </>}
  </div>;
}

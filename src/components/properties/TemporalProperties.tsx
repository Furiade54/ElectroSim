import { useState } from 'react';
import { COMPONENT_BY_KIND, TEMPORAL_KINDS, formatVoltage } from '../../circuit/catalog';
import type { CircuitNode } from '../../types';
import { useEditorStore } from '../../store/editor-store';
import type { TemporalTrace } from '../../simulation/transient/engine';

type Field={key:string;label:string;unit:string;fallback:number;min:number;max:number;scale?:number;step?:number};
function modelFields(node:CircuitNode):Field[]{
  const k=node.data.kind,d=COMPONENT_BY_KIND[k];
  const f=(key:string,label:string,unit:string,fallback:number,min:number,max:number,scale=1,step=.1)=>({key,label,unit,fallback,min,max,scale,step});
  const voltage=f('voltage',k==='AC_SOURCE'?'Tensión eficaz (RMS)':'Tensión nominal','V',d.voltage??12,.1,1000);
  const resistance=f('resistance','Resistencia','Ω',d.resistance??1000,.001,1e9);
  switch(k){
    case 'AC_SOURCE':case 'PULSE_SOURCE':return [voltage,f('frequency','Frecuencia','Hz',d.frequency??1,.01,1000,1,.1),...(k==='PULSE_SOURCE'?[f('dutyCycle','Ciclo útil','%',50,0,100,1,1)]:[])];
    case 'DIAC':return [f('breakover','Ruptura','V',32,1,300),f('holdingCurrent','Corriente de mantenimiento','mA',.002,.01,1000,1000)];
    case 'TRIAC':case 'SCR':return [f('gateCurrent','Disparo de compuerta','mA',.005,.01,1000,1000),f('holdingCurrent','Corriente de mantenimiento','mA',.005,.01,1000,1000)];
    case 'BC547':case 'TIP41C':case 'BC557':case 'TIP42C':case 'NPN_TRANSISTOR':return [f('gain','Ganancia nominal β','',d.gain??100,1,1000,1,1)];
    case 'NMOS':case 'PMOS':return [f('thresholdVoltage','Umbral Vgs','V',2.5,.1,30),resistance];
    case 'LAMP':return [voltage,f('ratedPower','Potencia nominal','W',5,.01,10000)];
    case 'LED_STRIP':case 'RELAY':return [voltage,resistance];
    case 'INDUCTOR':return [f('inductance','Inductancia','mH',.01,.00001,100000,1000),resistance];
    case 'LM358':return [f('gain','Ganancia en lazo abierto','',10000,1,100000,1,1)];
    default:return [];
  }
}
function NumericEditor({node,field}:{node:CircuitNode;field:Field}){
  const set=useEditorStore(s=>s.setModelParameter);
  const raw=typeof node.data[field.key]==='number'?node.data[field.key] as number:field.fallback;
  const scale=field.scale??1;
  const [draft,setDraft]=useState(String(Number((raw*scale).toPrecision(8))));
  const [error,setError]=useState(false);
  const commit=()=>{
    const value=Number(draft.replace(',','.'));
    if(!Number.isFinite(value)||value<field.min||value>field.max||draft.trim()===''){setError(true);return;}
    setError(false);set(node.id,field.key,value/scale);
  };
  return <label className="block text-[11px] text-slate-400">
    <span className="mb-1 block">{field.label} {field.unit&&`(${field.unit})`}</span>
    <div className="flex gap-1">
      <input aria-label={field.label} type="text" inputMode="decimal" value={draft} onChange={e=>{setDraft(e.target.value);setError(false);}}
       onKeyDown={e=>{if(e.key==='Enter')commit();}} className={`min-w-0 flex-1 rounded border bg-slate-950 px-2 py-1.5 font-mono text-xs text-slate-200 ${error?'border-red-500':'border-slate-700'}`}/>
      <button type="button" onClick={commit} className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 text-[10px] font-medium text-emerald-300">Aplicar</button>
    </div>
    {error&&<span className="text-red-400">Rango: {field.min}–{field.max} {field.unit}</span>}
  </label>;
}
function Trace({trace}:{trace:TemporalTrace[]}){
  if(trace.length<2)return <p className="text-[11px] text-slate-500">Esperando muestras…</p>;
  const min=Math.min(0,...trace.map(p=>p.voltage));const max=Math.max(0,...trace.map(p=>p.voltage));
  const span=Math.max(.1,max-min),first=trace[0].time,last=trace[trace.length-1].time;
  const xy=(p:TemporalTrace)=>`${42+ (p.time-first)/Math.max(.00001,last-first)*210},${12+(max-p.voltage)/span*95}`;
  return <div>
    <svg viewBox="0 0 264 132" className="w-full overflow-visible rounded bg-slate-950" role="img" aria-label="Gráfica de tensión en el tiempo">
      {[0,1,2,3,4].map(i=><line key={i} x1="42" x2="252" y1={12+i*23.75} y2={12+i*23.75} stroke="#334155" strokeWidth=".5"/>)}
      {[0,1,2,3,4].map(i=><line key={i} x1={42+i*52.5} x2={42+i*52.5} y1="12" y2="107" stroke="#334155" strokeWidth=".5"/>)}
      <text x="4" y="15" fill="#94a3b8" fontSize="9">{max.toFixed(1)} V</text>
      <text x="4" y="108" fill="#94a3b8" fontSize="9">{min.toFixed(1)} V</text>
      <polyline points={trace.map(xy).join(' ')} fill="none" stroke="#34d399" strokeWidth="1.6" strokeLinejoin="round"/>
      <text x="42" y="124" fill="#94a3b8" fontSize="9">{first.toFixed(2)} s</text>
      <text x="252" y="124" textAnchor="end" fill="#94a3b8" fontSize="9">{last.toFixed(2)} s</text>
    </svg>
    <div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>Mín. {formatVoltage(Math.min(...trace.map(p=>p.voltage)))}</span><span>Máx. {formatVoltage(Math.max(...trace.map(p=>p.voltage)))}</span></div>
  </div>;
}
export function TemporalProperties({node}:{node:CircuitNode}){
  const temporal=useEditorStore(s=>s.simulation?.temporal);
  const fields=modelFields(node);
  const visible=TEMPORAL_KINDS.has(node.data.kind)||fields.length>0;
  const state=temporal?.states[node.id];
  return <>
    {visible&&<section className="space-y-2 rounded-lg border border-slate-700 bg-slate-900 p-3">
      <p className="text-xs font-semibold text-emerald-300">Modelo electrónico</p>
      <p className="text-[11px] leading-relaxed text-slate-400">{COMPONENT_BY_KIND[node.data.kind].spec}</p>
      {node.data.kind==='TIMER_555'&&<p className="text-[11px] text-slate-400">TRIG &lt; ⅓ VCC activa OUT; THR &gt; ⅔ VCC desactiva OUT. RESET es activo bajo. DIS descarga la red RC.</p>}
      {fields.map(field=><NumericEditor key={`${node.id}:${field.key}:${node.data[field.key]??field.fallback}`} node={node} field={field}/>)}
      {state&&<div className="rounded bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300">{state}</div>}
    </section>}
    {temporal&&<section className="space-y-2 rounded-lg border border-emerald-500/25 bg-slate-900 p-3">
      <div className="flex items-center justify-between"><p className="text-xs font-semibold text-emerald-300">Osciloscopio virtual</p><span className="text-[10px] text-slate-500">V / t</span></div>
      <Trace trace={temporal.traces[node.id]??[]}/>
      <p className="text-[10px] text-slate-500">Tensión entre terminales de medición del componente.</p>
      <dl className="grid grid-cols-2 gap-1 text-[11px]">{COMPONENT_BY_KIND[node.data.kind].pins.map(p=><div className="contents" key={p.id}>
        <dt className="text-slate-400">{p.shortLabel}</dt><dd className="text-right font-mono text-slate-200">{(temporal.pinVoltages[`${node.id}:${p.id}`]??0).toFixed(2)} V</dd>
      </div>)}</dl>
    </section>}
  </>;
}

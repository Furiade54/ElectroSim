import { useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useReactFlow } from '@xyflow/react';
import { useEditorStore } from '../../store/editor-store';
import { parseSimulation } from '../../storage/simulation-db';
import basicLed from '../../../ejemplos/01_LED_con_tierra.json';
import zener from '../../../ejemplos/02_Regulador_zener.json';
import ldr from '../../../ejemplos/03_Divisor_LDR.json';
import dual from '../../../ejemplos/04_Dos_555_Destellador.json';
import dimmer from '../../../ejemplos/05_Regulador_AC_Triac.json';
import tip from '../../../ejemplos/06_Control_LED_TIP41C.json';

const projects=[
 {data:dual,mode:'Temporal',name:'Destellador con dos 555',description:'Módulos LED rojo y azul se alternan según la carga y descarga del capacitor.'},
 {data:dimmer,mode:'AC virtual',name:'Regulador de luz TRIAC',description:'DIAC, TRIAC, capacitor y potenciómetro; fuente virtual de 48 V RMS.'},
 {data:tip,mode:'Temporal',name:'Control LED con TIP41C',description:'BC547 y TIP41C en Darlington, con control de corriente mediante potenciómetro.'},
 {data:basicLed,mode:'DC',name:'LED con tierra',description:'Dos referencias GND forman un retorno común.'},
 {data:zener,mode:'DC',name:'Regulador Zener',description:'Red resistiva y diodo Zener para regulación aproximada.'},
 {data:ldr,mode:'DC',name:'Divisor con LDR',description:'Varía la iluminación desde las propiedades del sensor.'},
];
export function ExampleProjects(){
 const [open,setOpen]=useState(false);
 const [pending,setPending]=useState<number|null>(null);
 const importProject=useEditorStore(s=>s.importProject);
 const setSimulationMode=useEditorStore(s=>s.setSimulationMode);
 const nodes=useEditorStore(s=>s.nodes);
 const {fitBounds}=useReactFlow();
 const load=(index:number)=>{
  const snapshot=parseSimulation(JSON.stringify(projects[index].data));
  if(!snapshot)return;
  setSimulationMode('auto');importProject(snapshot);setOpen(false);setPending(null);
  const x=Math.min(...snapshot.nodes.map(n=>n.position.x)),y=Math.min(...snapshot.nodes.map(n=>n.position.y));
  const right=Math.max(...snapshot.nodes.map(n=>n.position.x+(n.data.kind==='TIMER_555'?208:128)));
  const bottom=Math.max(...snapshot.nodes.map(n=>n.position.y+150));
  window.setTimeout(()=>void fitBounds({x,y,width:right-x,height:bottom-y},{padding:'10%',duration:200}),100);
 };
 return <>
  <button type="button" aria-label="Circuitos de ejemplo" onClick={()=>{setPending(null);setOpen(true);}} title="Abrir circuitos de ejemplo" className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950/90 px-2 py-1 text-[10px] font-semibold text-slate-200">
   <BookOpen className="size-3.5"/> <span className="hidden min-[410px]:inline">Ejemplos</span>
  </button>
  {open&&createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm" onClick={()=>setOpen(false)}>
   <section role="dialog" aria-modal="true" aria-label="Circuitos de ejemplo" className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-xl border border-slate-700 bg-slate-900 shadow-2xl" onClick={e=>e.stopPropagation()}>
    <header className="flex items-center justify-between border-b border-slate-700 p-4">
     <div><h2 className="text-base font-semibold text-slate-100">Circuitos de ejemplo</h2><p className="mt-1 text-xs text-slate-400">Carga un circuito, pulsa PLAY y cambia los valores.</p></div>
     <button type="button" aria-label="Cerrar ejemplos" onClick={()=>setOpen(false)} className="grid size-9 place-items-center text-slate-300"><X size={18}/></button>
    </header>
    <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
     {projects.map((p,i)=><button key={p.name} type="button" onClick={()=>nodes.length?setPending(i):load(i)}
      className="block w-full rounded-lg border border-slate-700 bg-slate-950/65 p-3 text-left hover:border-emerald-400/50">
       <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-slate-100">{p.name}</span><span className="rounded bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-300">{p.mode}</span></div>
       <p className="mt-1 text-xs leading-relaxed text-slate-400">{p.description}</p>
     </button>)}
    </div>
    {pending!==null&&<footer className="space-y-2 border-t border-amber-500/40 bg-amber-500/5 p-3">
     <p className="text-xs text-amber-200">Se reemplazará el circuito del lienzo por «{projects[pending].name}». Guarda antes tus cambios si deseas conservarlos.</p>
     <div className="flex justify-end gap-2"><button className="rounded border border-slate-600 px-3 py-2 text-xs" onClick={()=>setPending(null)}>Cancelar</button><button className="rounded bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950" onClick={()=>load(pending)}>Cargar ejemplo</button></div>
    </footer>}
   </section>
  </div>,document.body)}
 </>;
}

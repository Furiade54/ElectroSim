import { describe,it,expect } from 'vitest';
import { TransientEngine } from '../src/simulation/transient/engine';
import type { CircuitNode, CircuitNodeData, ComponentKind } from '../src/types';
import type { Edge } from '@xyflow/react';
function n(id:string,kind:ComponentKind,data:Partial<CircuitNodeData>={}):CircuitNode{return {id,type:'circuit',position:{x:0,y:0},data:{kind,...data}};}
let eId=0;
function e(a:string,b:string):Edge{const [source,sourceHandle]=a.split(':'),[target,targetHandle]=b.split(':');return {id:`e${eId++}`,source,sourceHandle,target,targetHandle};}
function engine(nodes:CircuitNode[],pairs:string[][]){return new TransientEngine({nodes,edges:pairs.map(([a,b])=>e(a,b))});}
function evolve(en:TransientEngine,seconds:number){for(let i=0;i<Math.ceil(seconds/en.dt);i++)en.step();return en.outcome();}
describe('Simulador temporal',()=>{
  it('carga un RC siguiendo la constante de tiempo',()=>{
    const s=engine([n('b','BATTERY',{voltage:9}),n('r','RESISTOR',{resistance:1000}),n('c','CAPACITOR',{capacitance:100e-6})],[['b:positive','r:terminal1'],['r:terminal2','c:terminal1'],['c:terminal2','b:negative']]);
    const o=evolve(s,.1);expect(o.measurements!.c.voltage).toBeCloseTo(9*(1-Math.exp(-1)),1);
  });
  it('555 astable oscila por su red RC y alcanza niveles altos y bajos',()=>{
    const s=engine([n('b','BATTERY',{voltage:9}),n('ic','TIMER_555'),n('ra','RESISTOR',{resistance:1000}),n('rb','RESISTOR',{resistance:10000}),n('c','CAPACITOR',{capacitance:10e-6}),n('r','RESISTOR',{resistance:1000}),n('led','LED')],[
      ['b:positive','ic:vcc'],['b:positive','ic:reset'],['b:negative','ic:ground'],['b:positive','ra:terminal1'],['ra:terminal2','ic:discharge'],['ic:discharge','rb:terminal1'],['rb:terminal2','ic:trigger'],['ic:trigger','ic:threshold'],['ic:threshold','c:terminal1'],['c:terminal2','b:negative'],['ic:output','r:terminal1'],['r:terminal2','led:anode'],['led:cathode','b:negative']]);
    const o=evolve(s,1.5);const vals=o.temporal.traces.ic.map(v=>v.voltage);
    expect(Math.max(...vals)).toBeGreaterThan(7);expect(Math.min(...vals)).toBeLessThan(.3);
    const high=vals.filter(v=>v>5).length;expect(high).toBeGreaterThan(3);expect(high).toBeLessThan(vals.length-3);
  });
  it('fuente senoidal y puente entregan siempre polaridad positiva',()=>{
    const s=engine([n('a','AC_SOURCE',{voltage:12,frequency:60}),n('p','BRIDGE_RECTIFIER'),n('r','RESISTOR',{resistance:1000})],[['a:positive','p:ac1'],['a:negative','p:ac2'],['p:positive','r:terminal1'],['p:negative','r:terminal2']]);
    const o=evolve(s,.15);const vals=o.temporal.traces.r.map(v=>v.voltage);expect(Math.min(...vals)).toBeGreaterThan(-.01);expect(Math.max(...vals)).toBeGreaterThan(14);
  });
  it('BC547 conmuta una carga de acuerdo con la excitación de base',()=>{
    const make=(high:boolean)=>engine([n('b','BATTERY',{voltage:9}),n('q','BC547'),n('r','RESISTOR',{resistance:1000}),n('rb','RESISTOR',{resistance:10000}),n('led','LED')],[['b:positive','r:terminal1'],['r:terminal2','led:anode'],['led:cathode','q:collector'],['q:emitter','b:negative'],[high?'b:positive':'b:negative','rb:terminal1'],['rb:terminal2','q:base']]);
    expect(evolve(make(true),.01).actuators!.led.on).toBe(true);
    expect(evolve(make(false),.01).actuators!.led.on).toBe(false);
  });
  it('TRIAC en AC con disparo pasa corriente; sin disparo bloquea',()=>{
    const make=(gate:boolean)=>engine([n('a','AC_SOURCE',{voltage:12,frequency:60}),n('t','TRIAC'),n('l','LAMP',{voltage:12,ratedPower:5}),n('r','RESISTOR',{resistance:200})],[['a:positive','l:terminal1'],['l:terminal2','t:mt2'],['t:mt1','a:negative'],[gate?'a:positive':'a:negative','r:terminal1'],['r:terminal2','t:gate']]);
    const on=evolve(make(true),.15);const off=evolve(make(false),.15);
    expect(on.temporal.brightness.l).toBeGreaterThan(.2);expect(off.temporal.brightness.l).toBeLessThan(.01);
  });
  it('DIAC rompe a su umbral, luego TRIAC puede iluminar la carga (CA virtual)',()=>{
    const s=engine([n('a','AC_SOURCE',{voltage:48,frequency:60}),n('d','DIAC',{breakover:32}),n('t','TRIAC'),n('l','LAMP',{voltage:48,ratedPower:12}),n('r','RESISTOR',{resistance:1000}),n('c','CAPACITOR',{capacitance:1e-6})],[
      ['a:positive','l:terminal1'],['l:terminal2','t:mt2'],['t:mt1','a:negative'],['a:positive','r:terminal1'],['r:terminal2','c:terminal1'],['c:terminal2','a:negative'],['c:terminal1','d:terminal1'],['d:terminal2','t:gate']]);
    const o=evolve(s,.25);expect(o.temporal.brightness.l).toBeGreaterThan(.1);
  });
});
import dual from '../ejemplos/04_Dos_555_Destellador.json';
import dimmer from '../ejemplos/05_Regulador_AC_Triac.json';
import darlington from '../ejemplos/06_Control_LED_TIP41C.json';
import { parseSimulation } from '../src/storage/simulation-db';

describe('Circuitos de ejemplo importables',()=>{
  it('dos 555 alternan los módulos rojo y azul',()=>{
    const snapshot=parseSimulation(JSON.stringify(dual))!;
    const s=new TransientEngine(snapshot);
    let red=false,blue=false,both=false;
    for(let i=0;i<2000;i++){s.step();if(i%20===0){const o=s.outcome();const r=o.actuators!.red.on,b=o.actuators!.blue.on;red||=r&&!b;blue||=b&&!r;both||=r&&b;}}
    expect(red&&blue).toBe(true);expect(both).toBe(false);
  });
  it('dimmer de demostración conduce y puede modularse con el potenciómetro',()=>{
    const s=new TransientEngine(parseSimulation(JSON.stringify(dimmer))!);
    const a=evolve(s,.3).temporal.brightness.lamp;
    s.snapshot.nodes=s.snapshot.nodes.map(n=>n.id==='pot'?{...n,data:{...n.data,position:.95}}:n);
    const b=evolve(s,.3).temporal.brightness.lamp;
    expect(a).toBeGreaterThan(.05);expect(Math.abs(a-b)).toBeGreaterThan(.03);
  });
  it('control de LED con dos transistores cambia al modificar el potenciómetro',()=>{
    const snapshot=parseSimulation(JSON.stringify(darlington))!;
    const s=new TransientEngine(snapshot);
    const a=evolve(s,.1).actuators!.led.current!;
    s.snapshot.nodes=s.snapshot.nodes.map(n=>n.id==='pot'?{...n,data:{...n.data,position:.95}}:n);
    const b=evolve(s,.1).actuators!.led.current!;
    expect(a).toBeGreaterThan(.001);expect(a-b).toBeGreaterThan(.001);
  });
});

describe('Componentes ampliados',()=>{
  it.each(['NMOS','PMOS'] as const)('%s obedece tensión de compuerta',kind=>{
    const p=kind==='PMOS';
    const make=(on:boolean)=>engine([n('b','BATTERY',{voltage:9}),n('q',kind),n('r','RESISTOR',{resistance:1000})],[
      [p?'b:positive':'b:negative','q:source'],['q:drain','r:terminal1'],['r:terminal2',p?'b:negative':'b:positive'],
      [on?(p?'b:negative':'b:positive'):(p?'b:positive':'b:negative'),'q:gate']
    ]);
    expect(Math.abs(evolve(make(true),.01).measurements!.r.current!)).toBeGreaterThan(.008);
    expect(Math.abs(evolve(make(false),.01).measurements!.r.current!)).toBeLessThan(.00001);
  });
  it.each(['BC557','TIP42C'] as const)('%s conduce como PNP',kind=>{
    const s=engine([n('b','BATTERY',{voltage:9}),n('q',kind),n('r','RESISTOR',{resistance:1000}),n('rb','RESISTOR',{resistance:10000})],[
      ['b:positive','q:emitter'],['q:collector','r:terminal1'],['r:terminal2','b:negative'],['q:base','rb:terminal1'],['rb:terminal2','b:negative']]);
    expect(evolve(s,.01).measurements!.r.current!).toBeGreaterThan(.005);
  });
  it('SCR conduce con pulso y permanece enclavado en DC',()=>{
    const s=engine([n('b','BATTERY',{voltage:12}),n('p','PULSE_SOURCE',{voltage:5,frequency:5,dutyCycle:20}),n('r','RESISTOR',{resistance:100}),n('g','RESISTOR',{resistance:220}),n('t','SCR')],[
      ['b:positive','r:terminal1'],['r:terminal2','t:anode'],['t:cathode','b:negative'],['p:negative','b:negative'],['p:positive','g:terminal1'],['g:terminal2','t:gate']]);
    const o=evolve(s,.12);expect(o.temporal.states.t).toBe('Conduce');expect(o.measurements!.r.current!).toBeGreaterThan(.05);
  });
  it('relé conmuta carga separada mediante bobina',()=>{
    const s=engine([n('b','BATTERY',{voltage:12}),n('k','RELAY'),n('r','RESISTOR',{resistance:1000})],[
      ['b:positive','k:coilPlus'],['b:negative','k:coilMinus'],['b:positive','k:common'],['k:normallyOpen','r:terminal1'],['r:terminal2','b:negative']]);
    expect(evolve(s,.02).measurements!.r.current!).toBeGreaterThan(.01);
  });
  it('LM358 sigue tensión de entrada con realimentación negativa',()=>{
    const s=engine([n('b','BATTERY',{voltage:9}),n('p','BATTERY',{voltage:2}),n('op','LM358'),n('r','RESISTOR',{resistance:10000})],[
      ['b:positive','op:vcc'],['b:negative','op:ground'],['p:negative','b:negative'],['p:positive','op:inputPlus'],['op:output','op:inputMinus'],['op:output','r:terminal1'],['r:terminal2','b:negative']]);
    expect(evolve(s,.02).measurements!.op.voltage!).toBeCloseTo(2,2);
  });
  it('inductor se opone al cambio de corriente y converge a DC',()=>{
    const s=engine([n('b','BATTERY',{voltage:9}),n('l','INDUCTOR',{resistance:1,inductance:.1}),n('r','RESISTOR',{resistance:10})],[
      ['b:positive','l:terminal1'],['l:terminal2','r:terminal1'],['r:terminal2','b:negative']]);
    s.step();const a=s.outcome().measurements!.l.current!;
    const b=evolve(s,.05).measurements!.l.current!;
    expect(a).toBeLessThan(.1);expect(b).toBeGreaterThan(.75);
  });
});

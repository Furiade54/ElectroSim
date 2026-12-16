import { COMPONENT_BY_KIND, TEMPORAL_KINDS, effectiveResistance, findLedColor, isDiodeKind } from '../../circuit/catalog';
import { buildElectricalNodes, pinKey } from '../../circuit/model/electrical-nodes';
import { resolveWaterSensor } from '../../circuit/water-sensor';
import type { CircuitNode, ComponentKind } from '../../types';
import type { ActuatorState, EdgeFlow, SimulationOutcome, CircuitSnapshot } from '../types';

const SOURCE_KINDS = new Set<ComponentKind>(['BATTERY','POWER_SUPPLY','AC_SOURCE','PULSE_SOURCE']);
export function needsTransient(snapshot: CircuitSnapshot) {
  return snapshot.nodes.some(n => TEMPORAL_KINDS.has(n.data.kind)) ||
    (snapshot.nodes.some(n => n.data.kind === 'NPN_TRANSISTOR') &&
      snapshot.nodes.some(n => ['LDR','NTC','PTC','INDUCTOR','ELECTROLYTIC_CAPACITOR','DIODE','SCHOTTKY','ZENER'].includes(n.data.kind)));
}
interface Term { a: string; b: string; ca: string; cb: string; g: number; j: number; }
interface DeviceState {
  cap: number; coil: number; latch: boolean; diac: boolean; phase: number; brightness: number;
}
export interface TemporalTrace { time: number; voltage: number; }
export interface TemporalMeasurement { voltage: number | null; current: number | null; power: number | null; }
export interface TemporalOutcome extends SimulationOutcome {
  temporal: { time: number; dt: number; traces: Record<string, TemporalTrace[]>; pinVoltages: Record<string, number>; states: Record<string, string>; brightness: Record<string, number> };
}

const pos = (n:number|undefined, fallback:number, min=1e-8, max=1e9) => typeof n==='number' && Number.isFinite(n) && n>0 ? Math.min(max,Math.max(min,n)) : fallback;
const clamp = (n:number,min:number,max:number) => Math.max(min,Math.min(max,n));

/** Gaussian elimination with pivoting. A small leakage to the reference is used
 * for floating pins; these have approximate rather than uniquely-defined voltage. */
function linearSolve(matrix: number[][], rhs: number[]) {
  const n=rhs.length;
  for(let i=0;i<n;i++){
    let pivot=i;
    for(let j=i+1;j<n;j++) if(Math.abs(matrix[j][i])>Math.abs(matrix[pivot][i])) pivot=j;
    if(Math.abs(matrix[pivot][i])<1e-16) throw Error('Matriz temporal singular.');
    [matrix[i],matrix[pivot]]=[matrix[pivot],matrix[i]]; [rhs[i],rhs[pivot]]=[rhs[pivot],rhs[i]];
    const divisor=matrix[i][i];
    for(let j=i+1;j<n;j++){
      const k=matrix[j][i]/divisor;
      if(k===0)continue;
      matrix[j][i]=0;
      for(let c=i+1;c<n;c++) matrix[j][c]-=k*matrix[i][c];
      rhs[j]-=k*rhs[i];
    }
  }
  const x=Array(n).fill(0) as number[];
  for(let i=n-1;i>=0;i--){
    let v=rhs[i];for(let j=i+1;j<n;j++)v-=matrix[i][j]*x[j];
    x[i]=v/matrix[i][i];
    if(!Number.isFinite(x[i])||Math.abs(x[i])>1e7)throw Error('Solución temporal fuera de rango.');
  }
  return x;
}

export class TransientEngine {
  readonly snapshot: CircuitSnapshot;
  readonly dt: number;
  time=0;
  private readonly roots: Map<string,string>;
  private readonly indexes: Map<string,number>;
  private readonly reference: string;
  private readonly states=new Map<string,DeviceState>();
  private readonly traces:Record<string,TemporalTrace[]>={};
  private readonly connected=new Set<string>();
  private last: number[];
  private lastTerms: Term[]=[];
  private traceTime=0;
  private readonly traceInterval:number;

  constructor(snapshot:CircuitSnapshot) {
    this.snapshot=snapshot;
    const sources=snapshot.nodes.filter(n=>SOURCE_KINDS.has(n.data.kind));
    if(!sources.length)throw Error('Agrega una fuente DC, AC o de pulsos para simular.');
    if(snapshot.nodes.length>120)throw Error('El modo temporal admite hasta 120 componentes por circuito.');
    const ids=new Map(snapshot.nodes.map(n=>[n.id,n]));
    const edges=snapshot.edges.filter(e=>e.sourceHandle&&e.targetHandle&&
      ids.has(e.source)&&ids.has(e.target)&&
      COMPONENT_BY_KIND[ids.get(e.source)!.data.kind].pins.some(p=>p.id===e.sourceHandle)&&
      COMPONENT_BY_KIND[ids.get(e.target)!.data.kind].pins.some(p=>p.id===e.targetHandle));
    if(edges.length!==snapshot.edges.length)throw Error('Hay cables con terminales inexistentes.');
    // In transient mode switches are stamped as finite resistances so they can
    // report current. Prevent their automatic collapse as ideal connections.
    const rootAt=buildElectricalNodes(edges,snapshot.nodes.map(n=>({...n,data:{...n.data,closed:false}})));
    this.roots=new Map();
    for(const n of snapshot.nodes){
      const d=COMPONENT_BY_KIND[n.data.kind];
      for(const p of d.pins)this.roots.set(pinKey(n.id,p.id),rootAt(n.id,p.id));
      this.states.set(n.id,{cap:0,coil:0,latch:false,diac:false,phase:0,brightness:0});
      this.traces[n.id]=[];
    }
    for(const e of edges){this.connected.add(pinKey(e.source,e.sourceHandle!));this.connected.add(pinKey(e.target,e.targetHandle!));}
    const ref=snapshot.nodes.find(n=>n.data.kind==='GROUND');
    this.reference=ref?rootAt(ref.id,'ground'):rootAt(sources[0].id,'negative');
    this.indexes=new Map([...new Set(this.roots.values())].filter(r=>r!==this.reference).map((r,i)=>[r,i]));
    this.last=Array(this.indexes.size).fill(0);
    for(const n of sources)if(rootAt(n.id,'positive')===rootAt(n.id,'negative'))throw Error('Cortocircuito directo en una fuente.');
    const fast=Math.max(1,...sources.map(n=>n.data.kind==='AC_SOURCE'||n.data.kind==='PULSE_SOURCE'?pos(n.data.frequency,COMPONENT_BY_KIND[n.data.kind].frequency??1,0.01,1000):1));
    this.dt=Math.min(.001,1/(fast*120));
    this.traceInterval=fast>10?1/(fast*40):.01;
  }
  private at(key:string, values=this.last) {
    const root=this.roots.get(key);
    return root===undefined||root===this.reference?0:values[this.indexes.get(root)!]??0;
  }
  private diff(a:string,b:string,values=this.last){return this.at(a,values)-this.at(b,values);}
  private termCurrent(t:Term,v=this.last){return t.g*this.diff(t.ca,t.cb,v)+t.j;}

  private stampDevice(n:CircuitNode, guess:number[], terms:Term[]) {
    const d=n.data, def=COMPONENT_BY_KIND[d.kind], s=this.states.get(n.id)!;
    const k=(p:string)=>pinKey(n.id,p);
    const v=(a:string,b:string)=>this.diff(k(a),k(b),guess);
    const branch=(a:string,b:string,g:number,j=0,ca=a,cb=b)=>terms.push({a:k(a),b:k(b),ca:k(ca),cb:k(cb),g,j});
    const resist=(a:string,b:string,r:number)=>branch(a,b,1/Math.max(1e-7,r));
    const emf=(a:string,b:string,voltage:number,r:number)=>branch(a,b,1/r,-voltage/r);
    // Continuous piecewise-linear diode approximation with a smooth transition.
    // Linearization is performed on the present Newton guess, not a waveform preset.
    const junction=(a:string,b:string,vf:number,r:number,outputA=a,outputB=b,scale=1)=>{
      const x=v(a,b)-vf, eps=.002;
      const q=Math.hypot(x,eps);
      const current=(x+q)/(2*r);
      const g=(1+x/q)/(2*r);
      branch(outputA,outputB,scale*g,scale*(current-g*v(a,b)),a,b);
    };
    const supply=pos(d.voltage,def.voltage??9,.001,1000);
    const r=pos(d.resistance,def.resistance??1000);
    switch(d.kind){
      case 'GROUND':break;
      case 'BATTERY':case 'POWER_SUPPLY': emf('positive','negative',supply,.05);break;
      case 'AC_SOURCE':emf('positive','negative',supply*Math.SQRT2*Math.sin(2*Math.PI*pos(d.frequency,60,.01,1000)*this.time),.1);break;
      case 'PULSE_SOURCE':emf('positive','negative',((this.time*pos(d.frequency,1,.01,1000))%1)<clamp(d.dutyCycle??50,0,100)/100?supply:0,1);break;
      case 'RESISTOR':case 'BUZZER':case 'LDR':case 'NTC':case 'PTC':resist('terminal1','terminal2',pos(effectiveResistance(d),r));break;
      case 'SWITCH':resist('terminal1','terminal2',d.closed?.05:1e10);break;
      case 'WATER_GLASS':{
        const used=def.pins.filter(p=>this.connected.has(k(p.id))).map(p=>p.id);
        const w=resolveWaterSensor(n,used);
        if(w.conducting&&w.pinA&&w.pinB&&w.resistance)resist(w.pinA.id,w.pinB.id,w.resistance);
        break;
      }
      case 'POTENTIOMETER':{
        const p=clamp(d.position??.5,0,1);
        resist('terminal1','wiper',Math.max(.05,r*p));resist('wiper','terminal2',Math.max(.05,r*(1-p)));break;
      }
      case 'CAPACITOR':case 'ELECTROLYTIC_CAPACITOR':{
        const g=pos(d.capacitance,def.capacitance??1e-4,1e-12,10)/this.dt;
        branch('terminal1','terminal2',g,-g*s.cap);break;
      }
      case 'INDUCTOR':{
        const z=pos(d.inductance,def.inductance??.01,1e-8,100)/this.dt;
        branch('terminal1','terminal2',1/(z+r),s.coil*z/(z+r));break;
      }
      case 'DIODE':case 'SCHOTTKY':case 'LED':case 'ZENER':case 'LED_STRIP':{
        const vf=d.kind==='LED'?findLedColor(d.ledColor).forwardVoltage:d.kind==='LED_STRIP'?supply*.75:def.forwardVoltage??.7;
        junction('anode','cathode',vf,d.kind==='LED_STRIP'?r:2);
        if(d.kind==='ZENER')junction('cathode','anode',def.breakdownVoltage??5.1,2);
        break;
      }
      case 'BRIDGE_RECTIFIER':
        junction('ac1','positive',.7,2);junction('ac2','positive',.7,2);
        junction('negative','ac1',.7,2);junction('negative','ac2',.7,2);break;
      case 'LAMP':resist('terminal1','terminal2',supply*supply/pos(d.ratedPower,def.ratedPower??5));break;
      case 'TIMER_555':{
        resist('vcc','control',5000);resist('control','ground',10000);
        resist('vcc','reset',100000);resist('vcc','ground',5000);
        resist('trigger','ground',1e8);resist('threshold','ground',1e8);
        const power=v('vcc','ground')>=3.5;
        const high=s.latch&&power;
        resist('discharge','ground',high||!power?1e10:15);
        if(!power)resist('output','ground',1e6);
        else if(high)resist('output','vcc',25);else resist('output','ground',15);
        break;
      }
      case 'NPN_TRANSISTOR':case 'BC547':case 'TIP41C':case 'BC557':case 'TIP42C':{
        // Simplified Ebers-Moll transport: two forward junctions and dependent
        // currents. Each controlled branch balances terminal KCL.
        const pnp=d.kind==='BC557'||d.kind==='TIP42C';
        const beta=pos(d.gain,def.gain??100,1,1000), alpha=beta/(beta+1);
        if(!pnp){
          junction('base','emitter',.7,5,'base','emitter',1-alpha);
          junction('base','emitter',.7,5,'collector','emitter',alpha);
          junction('base','collector',.7,5,'base','collector',.5);
          junction('base','collector',.7,5,'emitter','collector',.5);
        }else{
          junction('emitter','base',.7,5,'emitter','base',1-alpha);
          junction('emitter','base',.7,5,'emitter','collector',alpha);
          junction('collector','base',.7,5,'collector','base',.5);
          junction('collector','base',.7,5,'collector','emitter',.5);
        }break;
      }
      case 'NMOS':case 'PMOS':{
        const p=d.kind==='PMOS', gs=(p?-1:1)*v('gate','source');
        const t=pos(d.thresholdVoltage,def.thresholdVoltage??2.5,.1,30);
        // Smooth gate transition around threshold; not a SPICE MOSFET model.
        const on=clamp((gs-t)/.5,0,1);
        resist('drain','source',1/(on/Math.max(.02,r)+1e-9));resist('gate','source',1e9);
        if(p)junction('drain','source',.7,2);else junction('source','drain',.7,2);
        break;
      }
      case 'DIAC':{
        const sign=s.phase||1;
        if(s.diac) emf('terminal1','terminal2',sign*5,30);
        else resist('terminal1','terminal2',1e9);
        break;
      }
      case 'SCR':case 'TRIAC':{
        const a=d.kind==='SCR'?'anode':'mt2', b=d.kind==='SCR'?'cathode':'mt1';
        if(d.kind==='SCR')junction('gate',b,.7,30);
        else {junction('gate',b,.7,30);junction(b,'gate',.7,30);}
        if(s.latch)emf(a,b,(s.phase||1)*.9,2);
        else resist(a,b,1e9);
        break;
      }
      case 'LM358':{
        const rail=v('vcc','ground');
        const gain=pos(d.gain,def.gain??10000,1,1e5);
        resist('inputPlus','ground',1e8);resist('inputMinus','ground',1e8);
        // Active-set output clamp. In the linear region the dependent voltage
        // source is solved simultaneously with the feedback circuit.
        if(s.phase===1) {
          branch('output','ground',1/50,1/50);
          branch('output','ground',-1/50,0,'vcc','ground');
        } else if(s.phase===-1)resist('output','ground',50);
        else {
          branch('output','ground',1/50);
          branch('output','ground',-gain/50,0,'inputPlus','inputMinus');
        }
        // VCC and V− are used by the clamp, without modeling quiescent current.
        if(rail<0) resist('vcc','ground',1e6);
        break;
      }
      case 'RELAY':{
        resist('coilPlus','coilMinus',r);
        resist('common','normallyOpen',s.latch?.05:1e10);
        resist('common','normallyClosed',s.latch?1e10:.05);
        break;
      }
      default: if(isDiodeKind(d.kind))junction('anode','cathode',def.forwardVoltage??.7,2);
    }
  }
  private solve(guess:number[]){
    const size=this.indexes.size;
    const terms:Term[]=[];
    for(const n of this.snapshot.nodes)this.stampDevice(n,guess,terms);
    const matrix=Array.from({length:size},(_,i)=>Array.from({length:size},(_,j)=>i===j?1e-10:0));
    const rhs=Array(size).fill(0) as number[];
    for(const t of terms){
      const ia=this.indexes.get(this.roots.get(t.a)!),ib=this.indexes.get(this.roots.get(t.b)!);
      const ca=this.indexes.get(this.roots.get(t.ca)!),cb=this.indexes.get(this.roots.get(t.cb)!);
      if(ia===ib)continue;
      if(ia!==undefined){if(ca!==undefined)matrix[ia][ca]+=t.g;if(cb!==undefined)matrix[ia][cb]-=t.g;rhs[ia]-=t.j;}
      if(ib!==undefined){if(ca!==undefined)matrix[ib][ca]-=t.g;if(cb!==undefined)matrix[ib][cb]+=t.g;rhs[ib]+=t.j;}
    }
    return {values:linearSolve(matrix,rhs),terms};
  }
  private residual(values:number[]) {
    const terms:Term[]=[];
    for(const n of this.snapshot.nodes)this.stampDevice(n,values,terms);
    const sum=values.map(v=>v*1e-10);
    for(const term of terms){
      const a=this.indexes.get(this.roots.get(term.a)!);
      const b=this.indexes.get(this.roots.get(term.b)!);
      const i=this.termCurrent(term,values);
      if(a!==undefined)sum[a]+=i;
      if(b!==undefined)sum[b]-=i;
    }
    return Math.hypot(...sum);
  }
  private nonlinearSolve(){
    let guess=this.last;
    let residual=this.residual(guess);
    for(let i=0;i<120;i++){
      const result=this.solve(guess);
      const error=Math.max(0,...result.values.map((v,k)=>Math.abs(v-guess[k])));
      if(error<1e-4){this.last=result.values;this.lastTerms=result.terms;return;}
      // Backtracking on the physical KCL residual reduces overshoot at transitions.
      let mix=1;
      let next=result.values;
      let trial=this.residual(next);
      while(trial>residual && mix>1/1024){
        mix*=.5;
        next=result.values.map((v,k)=>guess[k]+mix*(v-guess[k]));
        trial=this.residual(next);
      }
      if(trial<1e-9){
        this.last=next;this.lastTerms=[];
        for(const n of this.snapshot.nodes)this.stampDevice(n,next,this.lastTerms);
        return;
      }
      guess=next;residual=trial;
    }
    throw Error('El motor temporal no convergió. Revisa conexiones, parámetros y realimentación.');
  }
  private updateLatches(allowUnlatch:boolean){
    let changed=false;
    for(const n of this.snapshot.nodes){
      const d=n.data, def=COMPONENT_BY_KIND[d.kind], s=this.states.get(n.id)!;
      const v=(a:string,b:string)=>this.diff(pinKey(n.id,a),pinKey(n.id,b));
      const set=(next:boolean)=>{if(next!==s.latch){s.latch=next;changed=true;}};
      if(d.kind==='TIMER_555'){
        const supply=v('vcc','ground'), ctrl=clamp(v('control','ground'),0,supply);
        if(supply<3.5||v('reset','ground')<.7)set(false);
        else if(v('trigger','ground')<ctrl/2)set(true);
        else if(v('threshold','ground')>ctrl)set(false);
      } else if(d.kind==='DIAC'){
        const volts=v('terminal1','terminal2');
        if(!s.diac&&Math.abs(volts)>=pos(d.breakover,def.breakover??32)){s.diac=true;s.phase=Math.sign(volts)||1;changed=true;}
        else if(s.diac&&allowUnlatch&&(volts-s.phase*5)*s.phase/30<pos(d.holdingCurrent,def.holdingCurrent??.002)){s.diac=false;changed=true;}
      } else if(d.kind==='TRIAC'||d.kind==='SCR'){
        const a=d.kind==='TRIAC'?'mt2':'anode',b=d.kind==='TRIAC'?'mt1':'cathode';
        const av=v(a,b), gv=v('gate',b), gate=d.kind==='TRIAC'?Math.abs(gv):gv;
        if(!s.latch&&(d.kind==='TRIAC'||av>0)&&Math.abs(av)>.9&&(gate-.7)/30>=pos(d.gateCurrent,def.gateCurrent??.005)){
          s.phase=Math.sign(av)||1;set(true);
        }else if(s.latch&&allowUnlatch&&(av-s.phase*.9)*s.phase/2<pos(d.holdingCurrent,def.holdingCurrent??.005))set(false);
      }else if(d.kind==='LM358'){
        const gain=pos(d.gain,def.gain??10000,1,1e5),rail=Math.max(0,v('vcc','ground')-1);
        const target=gain*v('inputPlus','inputMinus');
        const next=target>rail?1:target<0?-1:0;
        if(next!==s.phase){s.phase=next;changed=true;}
      }else if(d.kind==='RELAY'){
        const nominal=pos(d.voltage,def.voltage??12);
        if(Math.abs(v('coilPlus','coilMinus'))>nominal*.75)set(true);
        else if(Math.abs(v('coilPlus','coilMinus'))<nominal*.3)set(false);
      }
    }
    return changed;
  }
  step(){
    this.time+=this.dt;
    this.nonlinearSolve();
    // Release latching devices once per step; re-evaluate gate events on the
    // resulting solution so a DIAC can trigger a TRIAC in the same step.
    if(this.updateLatches(true))this.nonlinearSolve();
    for(let i=0;i<3;i++){if(!this.updateLatches(false))break;this.nonlinearSolve();}
    const pinCurrents=this.pinCurrents();
    for(const n of this.snapshot.nodes){
      const s=this.states.get(n.id)!,d=n.data,def=COMPONENT_BY_KIND[d.kind];
      const v=(a:string,b:string)=>this.diff(pinKey(n.id,a),pinKey(n.id,b));
      if(d.kind==='CAPACITOR'||d.kind==='ELECTROLYTIC_CAPACITOR')s.cap=v('terminal1','terminal2');
      if(d.kind==='INDUCTOR')s.coil=pinCurrents.get(pinKey(n.id,'terminal1'))??0;
      if(d.kind==='LAMP'){
        const nominal=pos(d.ratedPower,def.ratedPower??5);
        const watts=Math.abs(v('terminal1','terminal2')*(pinCurrents.get(pinKey(n.id,'terminal1'))??0));
        s.brightness+=(clamp(watts/nominal,0,1)-s.brightness)*Math.min(1,this.dt/.06);
      }
    }
    if(this.time+1e-9>=this.traceTime+this.traceInterval){
      this.traceTime=this.time;
      for(const n of this.snapshot.nodes){
        const [a,b]=this.measurePins(n);
        this.traces[n.id].push({time:this.time,voltage:b?this.diff(pinKey(n.id,a),pinKey(n.id,b)):this.at(pinKey(n.id,a))});
        if(this.traces[n.id].length>200)this.traces[n.id].shift();
      }
    }
  }
  advance(seconds:number,maxSteps=600){
    const steps=Math.min(maxSteps,Math.max(1,Math.round(seconds/this.dt)));
    for(let i=0;i<steps;i++)this.step();
    return this.outcome();
  }
  private measurePins(n:CircuitNode):[string,string?]{
    switch(n.data.kind){
      case 'TIMER_555':case 'LM358':return ['output','ground'];
      case 'BC547':case 'TIP41C':case 'BC557':case 'TIP42C':case 'NPN_TRANSISTOR':return ['collector','emitter'];
      case 'NMOS':case 'PMOS':return ['drain','source'];
      case 'TRIAC':return ['mt2','mt1'];
      case 'SCR':return ['anode','cathode'];
      case 'BRIDGE_RECTIFIER':return ['positive','negative'];
      case 'RELAY':return ['coilPlus','coilMinus'];
      case 'POTENTIOMETER':return ['terminal1','terminal2'];
      default:return [COMPONENT_BY_KIND[n.data.kind].pins[0].id,COMPONENT_BY_KIND[n.data.kind].pins[1]?.id];
    }
  }
  private pinCurrents(){
    const net=new Map<string,number>();
    for(const t of this.lastTerms){const i=this.termCurrent(t);net.set(t.a,(net.get(t.a)??0)+i);net.set(t.b,(net.get(t.b)??0)-i);}
    return net;
  }
  private flow(injections:Map<string,number>){
    type Link={to:string;id?:string;reverse:boolean};
    const graph=new Map<string,Link[]>();
    const link=(a:string,b:string,id?:string)=>{graph.set(a,[...(graph.get(a)??[]),{to:b,id,reverse:false}]);graph.set(b,[...(graph.get(b)??[]),{to:a,id,reverse:true}]);};
    for(const e of this.snapshot.edges)if(e.sourceHandle&&e.targetHandle)link(pinKey(e.source,e.sourceHandle),pinKey(e.target,e.targetHandle),e.id);
    const grounds=this.snapshot.nodes.filter(n=>n.data.kind==='GROUND');
    for(const g of grounds.slice(1))link(pinKey(grounds[0].id,'ground'),pinKey(g.id,'ground'));
    const seen=new Set<string>(),flow:EdgeFlow={};
    const visit=(key:string):number=>{seen.add(key);let sum=injections.get(key)??0;
      for(const l of graph.get(key)??[]){if(seen.has(l.to))continue;const c=visit(l.to);if(l.id&&Math.abs(c)>1e-5)flow[l.id]=(c>0)!==l.reverse?'forward':'reverse';sum+=c;}return sum;};
    for(const key of graph.keys())if(!seen.has(key))visit(key);
    return flow;
  }
  outcome():TemporalOutcome{
    const pinCurrents=this.pinCurrents();
    const measurements:Record<string,TemporalMeasurement>={},pinVoltages:Record<string,number>={},states:Record<string,string>={},brightness:Record<string,number>={},actuators:Record<string,ActuatorState>={};
    let current=0;
    for(const n of this.snapshot.nodes){
      const d=n.data,def=COMPONENT_BY_KIND[d.kind],s=this.states.get(n.id)!;
      const [a,b]=this.measurePins(n),voltage=b?this.diff(pinKey(n.id,a),pinKey(n.id,b)):this.at(pinKey(n.id,a)),amps=pinCurrents.get(pinKey(n.id,a))??0;
      let power=0;
      for(const p of def.pins){const key=pinKey(n.id,p.id);pinVoltages[key]=this.at(key);power+=(pinCurrents.get(key)??0)*this.at(key);}
      measurements[n.id]={voltage,current:amps,power};
      if(SOURCE_KINDS.has(d.kind)){
        current+=Math.abs(amps);
        if(d.kind==='POWER_SUPPLY'&&Math.abs(amps)>pos(d.maxCurrent,def.maxCurrent??1)*1.001)throw Error('La fuente DC excedió su límite de corriente.');
      }
      if(d.kind==='LED'||d.kind==='BUZZER'||d.kind==='LED_STRIP'||d.kind==='LAMP'){
        const on=d.kind==='LAMP'?s.brightness>.025:d.kind==='BUZZER'?Math.abs(amps)>.001:amps>.0004;
        const level=d.kind==='LAMP'?s.brightness:clamp(Math.abs(amps)/(d.kind==='LED_STRIP'?.03:.015),0,1);
        brightness[n.id]=level;
        actuators[n.id]={kind:d.kind,nodeId:n.id,on,current:amps,voltage,diagnostics:[]};
      }
      if(d.kind==='TIMER_555')states[n.id]=s.latch?'ALTO':'BAJO';
      if(d.kind==='DIAC')states[n.id]=s.diac?'Conduce':'Bloqueado';
      if(['TRIAC','SCR','RELAY'].includes(d.kind))states[n.id]=s.latch?'Conduce':'Abierto';
      if(['BC547','TIP41C','BC557','TIP42C','NPN_TRANSISTOR','NMOS','PMOS'].includes(d.kind))states[n.id]=Math.abs(amps)>.0002?'Conduce':'Corte';
    }
    return {active:true,current,ledOn:Object.values(actuators).some(a=>(a.kind==='LED'||a.kind==='LED_STRIP')&&a.on),
      buzzerOn:Object.values(actuators).some(a=>a.kind==='BUZZER'&&a.on),flow:this.flow(pinCurrents),measurements,actuators,
      temporal:{time:this.time,dt:this.dt,traces:Object.fromEntries(Object.entries(this.traces).map(([id,t])=>[id,[...t]])),pinVoltages,states,brightness}};
  }
}

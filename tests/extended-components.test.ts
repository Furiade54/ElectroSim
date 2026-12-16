import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import type { CircuitNode, CircuitNodeData, ComponentKind } from '../src/types';
import { solveCircuit } from '../src/simulation/analog/circuit-solver';
import { analyzeElectricalCircuit, simulateCircuit } from '../src/simulation/analog/dc-simulator';
import { buildElectricalNodes } from '../src/circuit/model/electrical-nodes';
import { validateTopology } from '../src/circuit/validation/topology';
import { useEditorStore } from '../src/store/editor-store';
import { NodeChangeset } from '@xyflow/react';

function node(id: string, kind: ComponentKind, data: Partial<CircuitNodeData> = {}): CircuitNode {
  return { id, type: 'circuit', position: {x:0,y:0}, data:{kind,...data} };
}
function edge(id:string,source:string,sourceHandle:string,target:string,targetHandle:string):Edge {
  return {id,source,sourceHandle,target,targetHandle};
}
function series(kind: ComponentKind, first='terminal1', second='terminal2', data:Partial<CircuitNodeData>={}) {
  return {
    nodes:[node('b','BATTERY'),node('r','RESISTOR',{resistance:1000}),node('x',kind,data)],
    edges:[edge('e1','b','positive','r','terminal1'),edge('e2','r','terminal2','x',first),edge('e3','x',second,'b','negative')],
  };
}
describe('Tierra y catálogo ampliado DC',()=>{
  it('une referencias GND y cierra el retorno sin cable físico entre tierras',()=>{
    const nodes=[node('b','BATTERY'),node('r','RESISTOR'),node('g1','GROUND'),node('g2','GROUND')];
    const edges=[edge('e1','b','positive','r','terminal1'),edge('e2','r','terminal2','g1','ground'),edge('e3','g2','ground','b','negative')];
    const root=buildElectricalNodes(edges,nodes);
    expect(root('g1','ground')).toBe(root('g2','ground'));
    expect(validateTopology({nodes,edges}).valid).toBe(true);
    const result=analyzeElectricalCircuit({nodes,edges});
    expect(result.solution.success).toBe(true);
    expect(result.solution.pinVoltages['g1:ground']).toBe(0);
    expect(result.current).toBeCloseTo(0.009,8);
    expect(result.flow).toEqual({e1:'forward',e2:'forward',e3:'forward'});
  });
  it('permite fijar el positivo a 0 V y obtener un negativo de -9 V',()=>{
    const snapshot=series('LDR');
    snapshot.nodes.push(node('g','GROUND'));
    snapshot.edges.push(edge('ground','b','positive','g','ground'));
    const solution=solveCircuit(snapshot);
    expect(solution.success).toBe(true);
    expect(solution.pinVoltages['b:positive']).toBe(0);
    expect(solution.pinVoltages['b:negative']).toBeCloseTo(-9,8);
  });
  it('detecta cortocircuito a través de dos símbolos GND',()=>{
    const nodes=[node('b','BATTERY'),node('g1','GROUND'),node('g2','GROUND')];
    const edges=[edge('e1','b','positive','g1','ground'),edge('e2','g2','ground','b','negative')];
    expect(solveCircuit({nodes,edges}).success).toBe(false);
    expect(validateTopology({nodes,edges}).issues.some(x=>x.code==='short-circuit')).toBe(true);
  });
  it.each([['DIODE',0.7],['SCHOTTKY',0.3],['ZENER',0.7]] as const)('conduce %s con caída directa modelada', (kind,vf)=>{
    const snapshot=series(kind,'anode','cathode');
    const solution=solveCircuit(snapshot);
    expect(solution.success).toBe(true);
    expect(solution.components.x.voltage).toBeCloseTo(vf,8);
    expect(solution.components.x.current).toBeCloseTo((9-vf)/1000,8);
    expect(simulateCircuit(snapshot).current).toBeCloseTo((9-vf)/1000,8);
  });
  it('bloquea un diodo inverso',()=>{
    const solution=solveCircuit(series('DIODE','cathode','anode'));
    expect(solution.success).toBe(true);
    expect(solution.components.x.current).toBe(0);
    expect(solution.components.x.polarity).toBe('reverse');
  });
  it('resuelve la ruptura inversa del Zener sin violar balance de potencia',()=>{
    const solution=solveCircuit(series('ZENER','cathode','anode'));
    expect(solution.success).toBe(true);
    expect(solution.components.x.voltage).toBeCloseTo(-5.1,8);
    expect(solution.components.x.current).toBeCloseTo(-0.0039,8);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });
  it.each(['LDR','NTC','PTC','INDUCTOR'] as const)('calcula la resistencia DC ajustable de %s',(kind)=>{
    const result=analyzeElectricalCircuit(series(kind,'terminal1','terminal2',{resistance:2000}));
    expect(result.solution.success).toBe(true);
    expect(result.current).toBeCloseTo(0.003,8);
    expect(result.components.x.voltage).toBeCloseTo(6,8);
  });
  it('electrolítico bloquea corriente DC y advierte polaridad inversa',()=>{
    const solution=solveCircuit(series('ELECTROLYTIC_CAPACITOR','terminal2','terminal1'));
    expect(solution.success).toBe(true);
    expect(solution.components.x.current).toBe(0);
    expect(solution.components.x.voltage).toBeCloseTo(-9,8);
    expect(solution.diagnostics.some(x=>x.message.includes('polaridad invertida'))).toBe(true);
  });
  it('permite eliminar cualquier nuevo componente junto a sus cables',()=>{
    useEditorStore.setState({nodes:[],edges:[],simulation:null,status:'idle'});
    const store=useEditorStore.getState();
    store.addComponent('GROUND',{x:0,y:0});
    store.addComponent('DIODE',{x:200,y:0});
    const [g,d]=useEditorStore.getState().nodes;
    store.onConnect({source:g.id,sourceHandle:'ground',target:d.id,targetHandle:'cathode'});
    store.onNodesChange(new NodeChangeset([{type:'remove',id:g.id}]));
    expect(useEditorStore.getState().nodes).toHaveLength(1);
    expect(useEditorStore.getState().edges).toHaveLength(0);
  });
});

describe('Sensores variables',()=>{
  it('reduce la resistencia de una LDR al aumentar iluminación',()=>{
    const dark=analyzeElectricalCircuit(series('LDR','terminal1','terminal2',{lightLevel:0}));
    const bright=analyzeElectricalCircuit(series('LDR','terminal1','terminal2',{lightLevel:100}));
    expect(dark.solution.success && bright.solution.success).toBe(true);
    expect(bright.current!).toBeGreaterThan(dark.current!);
  });
  it('NTC conduce más al calentarse y PTC conduce menos',()=>{
    const measure=(kind:ComponentKind,temperature:number) => analyzeElectricalCircuit(series(kind,'terminal1','terminal2',{temperature})).current!;
    expect(measure('NTC',80)).toBeGreaterThan(measure('NTC',25));
    expect(measure('PTC',80)).toBeLessThan(measure('PTC',25));
  });
});

import ledExample from '../ejemplos/01_LED_con_tierra.json';
import zenerExample from '../ejemplos/02_Regulador_zener.json';
import ldrExample from '../ejemplos/03_Divisor_LDR.json';
import { parseSimulation } from '../src/storage/simulation-db';

describe('Ejemplos incluidos y persistencia',()=>{
  it.each([ledExample,zenerExample,ldrExample])('importa y resuelve $projectName',example=>{
    const snapshot=parseSimulation(JSON.stringify(example));
    expect(snapshot).not.toBeNull();
    const result=analyzeElectricalCircuit(snapshot!);
    expect(result.solution.success).toBe(true);
    expect(result.active).toBe(true);
    expect(result.solution.checks.kcl.passed).toBe(true);
    if (example === ledExample) expect(result.ledOn).toBe(true);
    if (example === zenerExample) expect(result.solution.components.z.voltage).toBeCloseTo(-5.1,8);
  });
});

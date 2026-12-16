import { COMPONENT_BY_KIND, EXTRA_COMPONENTS, isDiodeKind } from '../../circuit/catalog';
import { pinKey } from '../../circuit/model/electrical-nodes';
import { resolveWaterSensor } from '../../circuit/water-sensor';
import type { CircuitSnapshot, EdgeFlow, SimulationResult, ActuatorState } from '../types';
import type { CircuitSolution } from './circuit-solver';

const extraKinds = new Set(EXTRA_COMPONENTS.map(({kind}) => kind));

/** Preserve the original transistor simulation for its supported circuits. */
export function usesExtendedDC({ nodes }: CircuitSnapshot) {
  return nodes.some(node => extraKinds.has(node.data.kind)) ||
    (nodes.some(node => node.data.kind === 'GROUND') &&
      !nodes.some(node => node.data.kind === 'NPN_TRANSISTOR'));
}

/**
 * Ideal cables have no resistance. For an unambiguous net, pin currents determine
 * wire currents by KCL. In a net with loops, only animate a spanning tree;
 * individual currents in redundant ideal wires are not uniquely determined.
 */
function wireFlow({ nodes, edges }: CircuitSnapshot, solution: CircuitSolution): EdgeFlow {
  const injections = new Map<string, number>();
  const add = (pin: string, current: number) => injections.set(pin, (injections.get(pin) ?? 0) + current);
  const branch = (id: string, a: string, b: string, current: number) => {
    add(pinKey(id, a), current);
    add(pinKey(id, b), -current);
  };
  for (const node of nodes) {
    const result = solution.components[node.id];
    if (!result) continue;
    const kind = node.data.kind;
    const definition = COMPONENT_BY_KIND[kind];
    if (kind === 'POTENTIOMETER') {
      const p = Math.max(0, Math.min(1, node.data.position ?? 0.5));
      const r = node.data.resistance ?? definition.resistance ?? 10000;
      for (const [a,b,res] of [['terminal1','wiper',Math.max(r*p,1e-9)],['wiper','terminal2',Math.max(r*(1-p),1e-9)]] as const) {
        const va = solution.pinVoltages[pinKey(node.id,a)];
        const vb = solution.pinVoltages[pinKey(node.id,b)];
        if (va != null && vb != null) branch(node.id,a,b,(va-vb)/res);
      }
    } else if (kind === 'WATER_GLASS') {
      const used = [...new Set(edges.flatMap(edge => [
        ...(edge.source === node.id && edge.sourceHandle ? [edge.sourceHandle] : []),
        ...(edge.target === node.id && edge.targetHandle ? [edge.targetHandle] : []),
      ]))];
      const sensor = resolveWaterSensor(node, used);
      if (sensor.pinA && sensor.pinB && result.current != null) branch(node.id,sensor.pinA.id,sensor.pinB.id,result.current);
    } else if (result.current != null && definition.pins.length === 2 && kind !== 'SWITCH') {
      const pins = isDiodeKind(kind) ? ['anode','cathode'] :
        kind === 'BATTERY' || kind === 'POWER_SUPPLY' ? ['positive','negative'] : ['terminal1','terminal2'];
      branch(node.id,pins[0],pins[1],result.current);
    }
  }
  type Link = { to: string; id?: string; reversed: boolean };
  const graph = new Map<string, Link[]>();
  function link(a: string,b: string,id?: string) {
    graph.set(a,[...(graph.get(a) ?? []),{to:b,id,reversed:false}]);
    graph.set(b,[...(graph.get(b) ?? []),{to:a,id,reversed:true}]);
  }
  const ids = new Set(nodes.map(node => node.id));
  for (const edge of edges) {
    if (ids.has(edge.source) && ids.has(edge.target) && edge.sourceHandle && edge.targetHandle)
      link(pinKey(edge.source,edge.sourceHandle),pinKey(edge.target,edge.targetHandle),edge.id);
  }
  const grounds = nodes.filter(node => node.data.kind === 'GROUND');
  for (const ground of grounds.slice(1)) link(pinKey(grounds[0].id,'ground'),pinKey(ground.id,'ground'));
  for (const node of nodes) if (node.data.kind === 'SWITCH' && node.data.closed)
    link(pinKey(node.id,'terminal1'),pinKey(node.id,'terminal2'));
  const flow: EdgeFlow = {};
  const seen = new Set<string>();
  function visit(pin: string): number {
    seen.add(pin);
    let sum = injections.get(pin) ?? 0;
    for (const edge of graph.get(pin) ?? []) {
      if (seen.has(edge.to)) continue;
      const child = visit(edge.to);
      if (edge.id && Math.abs(child) > 1e-8) {
        flow[edge.id] = (child > 0) !== edge.reversed ? 'forward' : 'reverse';
      }
      sum += child;
    }
    return sum;
  }
  for (const pin of graph.keys()) if (!seen.has(pin)) visit(pin);
  return flow;
}

export function simulateExtendedDC(snapshot: CircuitSnapshot, solution: CircuitSolution): SimulationResult {
  const fail = (message: string): SimulationResult => ({
    ledOn: false, buzzerOn: false, active: false, current: null, flow: {}, actuators: {},
    diagnostics: [{ level: 'error', message }],
  });
  if (!solution.success) return fail(solution.diagnostics.find(d => d.severity === 'error')?.message ??
    'No existe una solución DC válida para este circuito.');
  const sources = snapshot.nodes.filter(node => node.data.kind === 'BATTERY' || node.data.kind === 'POWER_SUPPLY');
  for (const source of sources) {
    const current = solution.components[source.id]?.current;
    if (source.data.kind === 'POWER_SUPPLY' && current != null &&
      Math.abs(current) > (source.data.maxCurrent ?? COMPONENT_BY_KIND.POWER_SUPPLY.maxCurrent ?? Infinity)) {
      return fail('La corriente demandada supera el límite de la fuente. El modelo nodal ampliado no simula la regulación de corriente; aumenta la resistencia de carga o ajusta el límite.');
    }
  }
  const current = sources.reduce((sum, source) => sum + Math.max(0, -(solution.components[source.id]?.current ?? 0)), 0);
  const actuators: Record<string, ActuatorState> = {};
  const diagnostics: SimulationResult['diagnostics'] = [
    { level: current > 1e-9 ? 'success' : 'info', message: current > 1e-9
      ? 'Circuito resuelto en corriente continua (DC), con comprobación de las leyes eléctricas.'
      : 'No circula corriente desde las fuentes en el estado DC calculado.' },
  ];
  for (const node of snapshot.nodes) {
    const data = solution.components[node.id];
    if (!data) continue;
    const definition = COMPONENT_BY_KIND[node.data.kind];
    const kind = node.data.kind;
    if (kind === 'LED' || kind === 'BUZZER') {
      const magnitude = Math.abs(data.current ?? 0);
      const on = magnitude > 1e-9 && magnitude >= (definition.minCurrent ?? 0) &&
        magnitude <= (definition.maxCurrent ?? Infinity);
      if (magnitude > (definition.maxCurrent ?? Infinity)) {
        diagnostics.push({level:'warning',message:`${definition.name}: corriente superior a la nominal; riesgo de daño (modelo ideal).`});
      }
      actuators[node.id] = { kind, nodeId: node.id, on, current: data.current, voltage: data.voltage, diagnostics: [] };
    }
    if (kind === 'RESISTOR' && (data.power ?? 0) > (definition.maxPower ?? Infinity))
      diagnostics.push({level:'warning',message:'Resistencia por encima de su potencia nominal.'});
    if (extraKinds.has(kind) && data.current != null && Math.abs(data.current) > 1e-9) {
      diagnostics.push({level:'info',message:`${definition.name}: ${(data.voltage ?? 0).toFixed(3)} V · ${(data.current*1000).toFixed(3)} mA.`});
    }
  }
  return {
    active: true, current, flow: wireFlow(snapshot, solution), actuators,
    ledOn: Object.values(actuators).some(a => a.kind === 'LED' && a.on),
    buzzerOn: Object.values(actuators).some(a => a.kind === 'BUZZER' && a.on),
    diagnostics,
  };
}

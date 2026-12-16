import { create } from 'zustand';
import { addEdge } from '@xyflow/react';
import type { CSSProperties } from 'react';
import type {
  Connection,
  Edge,
  OnEdgesChange,
  OnNodesChange,
  XYPosition,
} from '@xyflow/react';
import {
  COMPONENT_BY_KIND,
  DEFAULT_WATER_LEVEL,
  DEFAULT_WATER_THRESHOLD,
  describePin as describeNodePin,
  findLedColor,
  formatCapacitance,
  formatResistance,
  formatVoltage,
  formatCurrentLimit,
} from '../circuit/catalog';
import { createEdgeId, normalizeEdgeIds } from '../circuit/connections/edge-id';
import { findTolerance } from '../circuit/resistor-colors';
import { findWireColor } from '../circuit/wires';
import type { WireColor } from '../circuit/wires';
import { TransientEngine, needsTransient } from '../simulation/transient/engine';
import { analyzeElectricalCircuit } from '../simulation/analog/electrical-analysis';
import { buildSimulationDiagnostics } from '../simulation/diagnostics';
import {
  deleteSimulation as deletePersistedSimulation,
  loadSimulation as loadPersistedSimulation,
  saveSimulation as persistSimulation,
} from '../storage/simulation-db';
import type { SimulationSnapshot } from '../storage/simulation-db';
import type { SimulationOutcome } from '../simulation/types';
import type {
  CircuitNode,
  ComponentKind,
  ConsoleLevel,
  ConsoleMessage,
  LedColor,
  SimulationStatus,
} from '../types';

interface EditorState {
  projectName: string;
  setProjectName: (name: string) => void;
  status: SimulationStatus;
  simulationMode: 'auto' | 'temporal';
  setSimulationMode: (mode: 'auto' | 'temporal') => void;
  setModelParameter: (nodeId: string, field: string, value: number) => void;
  simulation: SimulationOutcome | null;
  messages: ConsoleMessage[];
  nodes: CircuitNode[];
  edges: Edge[];
  draggingComponent: ComponentKind | null;
  setDraggingComponent: (kind: ComponentKind | null) => void;
  pendingDrop: { kind: ComponentKind; screenX: number; screenY: number } | null;
  requestDropAtScreen: (kind: ComponentKind, screenX: number, screenY: number) => void;
  clearPendingDrop: () => void;
  log: (level: ConsoleLevel, message: string) => void;
  onNodesChange: OnNodesChange<CircuitNode>;
  onEdgesChange: OnEdgesChange;
  onConnect: (connection: Connection) => void;
  addComponent: (kind: ComponentKind, position: XYPosition) => void;
  copySelectedNodes: () => boolean;
  pasteNodes: () => void;
  selectNode: (nodeId: string) => void;
  setResistance: (nodeId: string, resistance: number) => void;
  setSensorInput: (nodeId: string, value: number) => void;
  setPotentiometerPosition: (nodeId: string, position: number) => void;
  setWaterLevel: (nodeId: string, level: number) => void;
  setAlarmThreshold: (nodeId: string, threshold: number) => void;
  setCapacitance: (nodeId: string, capacitance: number) => void;
  setTolerance: (nodeId: string, tolerance: number) => void;
  setVoltage: (nodeId: string, voltage: number) => void;
  setMaxCurrent: (nodeId: string, maxCurrent: number) => void;
  toggleSwitch: (nodeId: string) => void;
  setLedColor: (nodeId: string, color: LedColor) => void;
  setEdgeColor: (edgeId: string, color: WireColor) => void;
  flipComponent: (nodeId: string) => void;
  rotateComponent: (nodeId: string) => void;
  clearCircuit: () => void;
  startSimulation: () => void;
  stopSimulation: () => void;
  applySimulationFix: () => void;
  saveCurrentSimulation: (name: string) => Promise<boolean>;
  loadSavedSimulation: (id: string) => Promise<boolean>;
  deleteSavedSimulation: (id: string) => Promise<boolean>;
  importProject: (snapshot: SimulationSnapshot) => void;
  clearConsole: () => void;
}

let nextMessageId = 1;
let temporalLoop: ReturnType<typeof setInterval> | undefined;
let temporalEngine: TransientEngine | undefined;
function stopTemporalLoop(){ if(temporalLoop !== undefined) clearInterval(temporalLoop); temporalLoop=undefined; temporalEngine=undefined; }
let fallbackId = 0;
const PASTE_OFFSET = 40;
let nodeClipboard: { data: CircuitNode['data']; position: XYPosition }[] = [];

/**
 * Los móviles que abren la app por HTTP en la red local no están en un
 * contexto seguro, así que `crypto.randomUUID` no existe. Usamos un
 * identificador alternativo para evitar que la app falle al añadir componentes.
 */
function createComponentId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  fallbackId += 1;
  return `component-${Date.now().toString(36)}-${fallbackId}`;
}

function describePin(nodes: CircuitNode[], nodeId: string, pinId: string) {
  const node = nodes.find((candidate) => candidate.id === nodeId);
  return node ? describeNodePin(node, pinId) : pinId;
}

function hasStructuralChange(changes: { toArray(): { type: string }[] }) {
  return changes.toArray().some((change) => change.type === 'add' || change.type === 'remove');
}

export const useEditorStore = create<EditorState>((set, get) => ({
  projectName: '',
  status: 'idle',
  simulationMode: 'auto',
  simulation: null,
  messages: [],
  nodes: [],
  edges: [],
  draggingComponent: null,
  pendingDrop: null,

  setSimulationMode: (mode) => { stopTemporalLoop(); set({simulationMode:mode,status:'idle',simulation:null}); },
  setModelParameter: (nodeId,field,value) => {
    const allowed=['voltage','frequency','dutyCycle','inductance','breakover','gain','thresholdVoltage','gateCurrent','holdingCurrent','ratedPower','resistance'];
    if(!allowed.includes(field)||!Number.isFinite(value)||value<0||(value===0&&field!=='dutyCycle'))return;
    const node=get().nodes.find(n=>n.id===nodeId);
    if(!node)return;
    const max: Record<string,number>={voltage:1000,frequency:1000,dutyCycle:100,inductance:100,breakover:300,gain:100000,thresholdVoltage:30,gateCurrent:1,holdingCurrent:1,ratedPower:10000,resistance:1e9};
    if(value>max[field])return;
    const live=get().status==='running'&&temporalEngine&&field!=='frequency';
    if(!live)stopTemporalLoop();
    set(state=>({nodes:state.nodes.map(n=>n.id===nodeId?{...n,data:{...n.data,[field]:value}}:n),...(live?{}:{status:'idle' as const,simulation:null})}));
    if(live&&temporalEngine)temporalEngine.snapshot.nodes=get().nodes;
  },
  setProjectName: (name) => set({ projectName: name }),

  setDraggingComponent: (kind) => set({ draggingComponent: kind }),

  requestDropAtScreen: (kind, screenX, screenY) =>
    set({ pendingDrop: { kind, screenX, screenY } }),

  clearPendingDrop: () => set({ pendingDrop: null }),

  log: (level, message) =>
    set((state) => ({
      messages: [
        ...state.messages,
        { id: nextMessageId++, level, message, timestamp: new Date() },
      ],
    })),

  onNodesChange: (changes) => {
    const structural = hasStructuralChange(changes);

    const removedIds = new Set<string>();
    for (const change of changes.toArray()) {
      if (change.type === 'remove') removedIds.add(change.id);
    }

    set((state) => ({
      nodes: changes.applyTo(state.nodes),
      // Los cables conectados a un componente eliminado deben desaparecer con él;
      // si se quedan, siguen uniendo pines y falsean la simulación.
      edges:
        removedIds.size > 0
          ? state.edges.filter(
              (edge) => !removedIds.has(edge.source) && !removedIds.has(edge.target),
            )
          : state.edges,
      ...(structural ? { simulation: null, status: 'idle' as const } : {}),
    }));
  },

  onEdgesChange: (changes) => {
    const structural = hasStructuralChange(changes);
    set((state) => ({
      edges: changes.applyTo(state.edges),
      ...(structural ? { simulation: null, status: 'idle' as const } : {}),
    }));
  },

  onConnect: (connection) => {
    const { source, target, sourceHandle, targetHandle } = connection;
    if (!source || !target || !sourceHandle || !targetHandle) return;

    const { edges, nodes } = get();
    const nextEdges = addEdge(
      { ...connection, id: createEdgeId(connection), type: 'smoothstep' },
      edges,
    );

    if (nextEdges.length === edges.length) {
      get().log('info', 'Ese cable ya existe.');
      return;
    }

    set({
      edges: nextEdges,
      simulation: null,
      status: 'idle',
    });
    get().log(
      'success',
      `Cable conectado: ${describePin(nodes, source, sourceHandle)} → ${describePin(nodes, target, targetHandle)}.`,
    );
  },

  addComponent: (kind, position) => {
    const data =
      kind === 'WATER_GLASS'
        ? { kind, nivelAgua: DEFAULT_WATER_LEVEL, umbralAlarma: DEFAULT_WATER_THRESHOLD }
        : { kind };
    set((state) => ({
      nodes: [
        ...state.nodes,
        { id: createComponentId(), type: 'circuit', data, position },
      ],
      simulation: null,
      status: 'idle',
    }));
    get().log('info', `Componente añadido al lienzo: ${COMPONENT_BY_KIND[kind].name}.`);
  },

  copySelectedNodes: () => {
    const selected = get().nodes.filter((node) => node.selected);
    if (selected.length === 0) return false;

    nodeClipboard = selected.map((node) => ({
      data: { ...node.data },
      position: { ...node.position },
    }));
    return true;
  },

  pasteNodes: () => {
    if (nodeClipboard.length === 0) return;

    nodeClipboard = nodeClipboard.map((entry) => ({
      ...entry,
      position: { x: entry.position.x + PASTE_OFFSET, y: entry.position.y + PASTE_OFFSET },
    }));

    const pasted: CircuitNode[] = nodeClipboard.map((entry) => ({
      id: createComponentId(),
      type: 'circuit',
      position: { ...entry.position },
      data: { ...entry.data },
      selected: true,
    }));

    set((state) => ({
      nodes: [
        ...state.nodes.map((node) => (node.selected ? { ...node, selected: false } : node)),
        ...pasted,
      ],
      simulation: null,
      status: 'idle',
    }));

    const label =
      pasted.length === 1
        ? `Componente pegado en el lienzo: ${COMPONENT_BY_KIND[nodeClipboard[0].data.kind].name}.`
        : `${pasted.length} componentes pegados en el lienzo.`;
    get().log('info', label);
  },

  selectNode: (nodeId) =>
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? { ...node, selected: true }
          : node.selected
            ? { ...node, selected: false }
            : node,
      ),
      edges: state.edges.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)),
    })),

  setSensorInput: (nodeId, value) => {
    const node = get().nodes.find(n => n.id === nodeId);
    if (!node || !Number.isFinite(value)) return;
    const kind = node.data.kind;
    if (kind !== 'LDR' && kind !== 'NTC' && kind !== 'PTC') return;
    const field = kind === 'LDR' ? 'lightLevel' : 'temperature';
    const previousRunning = get().status === 'running';
    set(state => ({
      nodes: state.nodes.map(n => n.id === nodeId ? {...n, data: {...n.data, [field]: Math.min(100, Math.max(0, value))}} : n),
      simulation: null, status: 'idle',
    }));
    if (previousRunning) get().startSimulation();
  },

  setResistance: (nodeId, resistance) => {
    if (!Number.isFinite(resistance) || resistance <= 0) return;
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (
      !node ||
      (COMPONENT_BY_KIND[node.data.kind].resistance === undefined && node.data.kind !== 'RESISTOR' &&
        node.data.kind !== 'WATER_GLASS' &&
        node.data.kind !== 'POTENTIOMETER' &&
        node.data.kind !== 'BUZZER')
    ) {
      return;
    }

    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, resistance } }
          : candidate,
      ),
      simulation: null,
      status: 'idle',
    }));
    const label =
      node.data.kind === 'WATER_GLASS'
        ? 'del vaso de agua'
        : node.data.kind === 'POTENTIOMETER'
          ? 'del potenciómetro'
          : node.data.kind === 'BUZZER'
            ? 'del zumbador'
            : 'de la resistencia';
    get().log('info', `Valor ${label} actualizado a ${formatResistance(resistance)}.`);
  },

  setPotentiometerPosition: (nodeId, position) => {
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.data.kind !== 'POTENTIOMETER') return;

    const clamped = Math.min(1, Math.max(0, position));
    const live=get().status==='running'&&!!temporalEngine;
    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, position: clamped } }
          : candidate,
      ),
      ...(live?{}:{simulation:null,status:'idle' as const}),
    }));
    if(live&&temporalEngine)temporalEngine.snapshot.nodes=get().nodes;
    get().log('info', `Cursor del potenciómetro al ${Math.round(clamped * 100)} %.`);
  },

  setWaterLevel: (nodeId, level) => {
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.data.kind !== 'WATER_GLASS') return;

    const clamped = Math.min(100, Math.max(0, level));
    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, nivelAgua: clamped } }
          : candidate,
      ),
      simulation: null,
      status: 'idle',
    }));
    get().log('info', `Nivel de agua actualizado al ${Math.round(clamped)} %.`);
  },

  setAlarmThreshold: (nodeId, threshold) => {
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.data.kind !== 'WATER_GLASS') return;

    const clamped = Math.min(100, Math.max(0, threshold));
    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, umbralAlarma: clamped } }
          : candidate,
      ),
      simulation: null,
      status: 'idle',
    }));
    get().log('info', `Umbral de alarma del vaso de agua actualizado al ${Math.round(clamped)} %.`);
  },

  setCapacitance: (nodeId, capacitance) => {
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (!node || (node.data.kind !== 'CAPACITOR' && node.data.kind !== 'ELECTROLYTIC_CAPACITOR') || !Number.isFinite(capacitance) || capacitance <= 0) return;

    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, capacitance } }
          : candidate,
      ),
      simulation: null,
      status: 'idle',
    }));
    get().log('info', `Capacitancia actualizada a ${formatCapacitance(capacitance)}.`);
  },

  setTolerance: (nodeId, tolerance) => {
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.data.kind !== 'RESISTOR') return;

    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, tolerance } }
          : candidate,
      ),
      simulation: null,
      status: 'idle',
    }));
    get().log('info', `Tolerancia de la resistencia actualizada a ${findTolerance(tolerance).label}.`);
  },

  setVoltage: (nodeId, voltage) => {
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (!node || (node.data.kind !== 'BATTERY' && node.data.kind !== 'POWER_SUPPLY')) return;

    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, voltage } }
          : candidate,
      ),
      simulation: null,
      status: 'idle',
    }));
    const label = node.data.kind === 'POWER_SUPPLY' ? 'la fuente' : 'la batería';
    get().log('info', `Voltaje de ${label} actualizado a ${formatVoltage(voltage)}.`);
  },

  setMaxCurrent: (nodeId, maxCurrent) => {
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.data.kind !== 'POWER_SUPPLY') return;

    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, maxCurrent } }
          : candidate,
      ),
      simulation: null,
      status: 'idle',
    }));
    get().log(
      'info',
      `Límite de corriente de la fuente actualizado a ${formatCurrentLimit(maxCurrent)}.`,
    );
  },

  toggleSwitch: (nodeId) => {
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.data.kind !== 'SWITCH') return;

    const closed = !(node.data.closed ?? false);
    const wasRunning = get().status === 'running';

    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, closed } }
          : candidate,
      ),
      // Si la simulación está en marcha, se reevalúa abajo sin detenerla.
      ...(wasRunning ? {} : { simulation: null, status: 'idle' as const }),
    }));
    get().log('info', `Interruptor ${closed ? 'cerrado' : 'abierto'}.`);

    // El interruptor afecta en vivo: no hace falta volver a pulsar PLAY.
    if (wasRunning && temporalEngine) { temporalEngine.snapshot.nodes=get().nodes; }
    else if (wasRunning) {
      set({ status: 'idle' });
      get().startSimulation();
    }
  },

  setLedColor: (nodeId, color) => {
    const node = get().nodes.find((candidate) => candidate.id === nodeId);
    if (!node || (node.data.kind !== 'LED' && node.data.kind !== 'LED_STRIP')) return;

    set((state) => ({
      nodes: state.nodes.map((candidate) =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, ledColor: color } }
          : candidate,
      ),
      simulation: null,
      status: 'idle',
    }));
    get().log('info', `Color del LED actualizado a ${findLedColor(color).name.toLowerCase()}.`);
  },

  setEdgeColor: (edgeId, color) => {
    const definition = findWireColor(color);

    set((state) => ({
      edges: state.edges.map((edge) =>
        edge.id === edgeId
          ? {
              ...edge,
              data: { ...edge.data, wireColor: color },
              style: { ...edge.style, '--wire-color': definition.color } as CSSProperties,
            }
          : edge,
      ),
    }));
  },

  flipComponent: (nodeId) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? { ...node, data: { ...node.data, flipped: !node.data.flipped } }
          : node,
      ),
    }));
  },

  rotateComponent: (nodeId) => {
    set((state) => ({
      nodes: state.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                rotation: ((node.data.rotation ?? 0) + 90) % 360,
              },
            }
          : node,
      ),
    }));
  },

  clearCircuit: () => {
    if (get().nodes.length === 0 && get().edges.length === 0) {
      get().log('info', 'El lienzo ya está vacío.');
      return;
    }

    set({ nodes: [], edges: [], simulation: null, status: 'idle' });
    get().log('warning', 'Lienzo limpiado. Se eliminaron todos los componentes y cables.');
  },

  startSimulation: () => {
    if (get().status === 'running') return;

    const { nodes, edges } = get();
    stopTemporalLoop();
    if(get().simulationMode==='temporal'||needsTransient({nodes,edges})){
      try{
        const engine=new TransientEngine({nodes,edges});
        temporalEngine=engine;
        const outcome=engine.advance(.01);
        set({status:'running',simulation:outcome});
        get().log('success','Motor temporal activo: AC, pulsos, carga/descarga y semiconductores. Modelos educativos.');
        const floating=nodes.filter(n=>n.data.kind==='TIMER_555'&&!edges.some(e=>(e.source===n.id&&e.sourceHandle==='reset')||(e.target===n.id&&e.targetHandle==='reset')));
        if(floating.length)get().log('warning','555: reset sin conectar se interpreta con pull-up débil en este modelo.');
        temporalLoop=setInterval(()=>{
          if(temporalEngine!==engine||get().status!=='running'){stopTemporalLoop();return;}
          try{
            // Bounded work per tick: simulator time may run slower on a phone.
            const next=engine.advance(.035,360);
            set({simulation:next});
          }catch(err){
            stopTemporalLoop();set({status:'stopped',simulation:null});
            get().log('error',err instanceof Error?err.message:String(err));
          }
        },45);
      }catch(err){
        stopTemporalLoop();set({status:'stopped',simulation:null});
        get().log('error',err instanceof Error?err.message:String(err));
      }
      return;
    }
    const result = analyzeElectricalCircuit({ nodes, edges });

    const active = result.active;
    set({
      status: active ? 'running' : 'stopped',
      simulation: {
        ledOn: result.ledOn,
        buzzerOn: result.buzzerOn,
        active,
        current: result.current,
        flow: result.flow,
        actuators: result.actuators ?? {},
        measurements: result.solution.success ? result.solution.components : undefined,
        ...(result.fix ? { fix: result.fix } : {}),
      },
    });

    for (const diagnostic of buildSimulationDiagnostics(result)) {
      get().log(diagnostic.level, diagnostic.message);
    }
  },

  stopSimulation: () => {
    stopTemporalLoop();
    if (get().status === 'idle') return;
    set({ status: 'stopped', simulation: null });
    get().log('warning', 'Simulación detenida. Los componentes vuelven a su estado inicial.');
  },

  applySimulationFix: () => {
    const { simulation, edges } = get();
    const fix = simulation?.fix;
    if (!fix || fix.kind !== 'invert-led') return;

    // Intercambia los cables conectados al ánodo y al cátodo del LED.
    const swapHandle = (nodeId: string, handle: string | null | undefined) => {
      if (nodeId !== fix.nodeId) return handle;
      if (handle === 'anode') return 'cathode';
      if (handle === 'cathode') return 'anode';
      return handle;
    };

    const swappedEdges = normalizeEdgeIds(
      edges.map((edge) => {
        const sourceHandle = swapHandle(edge.source, edge.sourceHandle);
        const targetHandle = swapHandle(edge.target, edge.targetHandle);
        return sourceHandle === edge.sourceHandle && targetHandle === edge.targetHandle
          ? edge
          : { ...edge, sourceHandle, targetHandle };
      }),
    );

    set({ edges: swappedEdges, simulation: null, status: 'idle' });
    get().log(
      'success',
      'Polaridad corregida: se intercambiaron los cables del ánodo y el cátodo del LED.',
    );
    get().startSimulation();
  },

  saveCurrentSimulation: async (name) => {
    const { nodes, edges } = get();
    try {
      await persistSimulation(name, { projectName: name, nodes, edges });
      set({ projectName: name });
      get().log('success', `Simulación guardada en IndexedDB: ${name}.`);
      return true;
    } catch {
      get().log('error', 'No se pudo guardar la simulación. IndexedDB no está disponible.');
      return false;
    }
  },

  loadSavedSimulation: async (id) => {
    try {
      const saved = await loadPersistedSimulation(id);
      if (!saved) {
        get().log('error', 'No se encontró la simulación guardada.');
        return false;
      }

      set({
        projectName: saved.name,
        nodes: saved.nodes.map((node) => ({ ...node, selected: false })),
        edges: normalizeEdgeIds(saved.edges.map((edge) => ({ ...edge, selected: false }))),
        simulation: null,
        status: 'idle',
      });
      get().log('success', `Simulación cargada: ${saved.name}.`);
      return true;
    } catch {
      get().log('error', 'No se pudo cargar la simulación desde IndexedDB.');
      return false;
    }
  },

  importProject: (snapshot) => {
    set({
      projectName: snapshot.projectName,
      nodes: snapshot.nodes.map((node) => ({ ...node, selected: false })),
      edges: normalizeEdgeIds(snapshot.edges.map((edge) => ({ ...edge, selected: false }))),
      simulation: null,
      status: 'idle',
    });
    get().log('success', `Proyecto importado: ${snapshot.projectName}.`);
  },

  deleteSavedSimulation: async (id) => {
    try {
      await deletePersistedSimulation(id);
      get().log('info', 'Simulación eliminada de IndexedDB.');
      return true;
    } catch {
      get().log('error', 'No se pudo eliminar la simulación de IndexedDB.');
      return false;
    }
  },

  clearConsole: () => set({ messages: [] }),
}));

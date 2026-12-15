import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decodeProjectFromUrl,
  encodeProjectForUrl,
  parseSimulation,
  serializeSimulation,
} from '../src/storage/simulation-db';
import type { SimulationSnapshot } from '../src/storage/simulation-db';
import { useEditorStore } from '../src/store/editor-store';

const snapshot: SimulationSnapshot = {
  projectName: 'Circuito LED 9 V',
  nodes: [
    {
      id: 'battery',
      type: 'circuit',
      position: { x: 0, y: 0 },
      data: { kind: 'BATTERY' },
    },
  ],
  edges: [
    {
      id: 'e1',
      source: 'battery',
      sourceHandle: 'positive',
      target: 'battery',
      targetHandle: 'negative',
    },
  ],
};

describe('serialización de simulaciones', () => {
  it('conserva los nodos y cables al pasar por JSON', () => {
    const parsed = parseSimulation(serializeSimulation(snapshot));

    expect(parsed).toEqual(snapshot);
  });

  it('devuelve null si el JSON no es válido', () => {
    expect(parseSimulation('{')).toBeNull();
  });

  it('devuelve null si faltan los nodos o los cables', () => {
    expect(parseSimulation(JSON.stringify({ projectName: 'X' }))).toBeNull();
  });

  it('usa un nombre por defecto si falta', () => {
    const parsed = parseSimulation(JSON.stringify({ nodes: [], edges: [] }));

    expect(parsed?.projectName).toBe('Circuito');
  });

  it('rechaza nodos con un tipo de componente desconocido o sin datos', () => {
    const unknownKind = {
      nodes: [
        {
          id: 'battery',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'BATTERY_12V' },
        },
      ],
      edges: [],
    };
    const missingPosition = {
      nodes: [{ id: 'battery', type: 'circuit', data: { kind: 'BATTERY' } }],
      edges: [],
    };

    expect(parseSimulation(JSON.stringify(unknownKind))).toBeNull();
    expect(parseSimulation(JSON.stringify(missingPosition))).toBeNull();
  });

  it('migra el tipo antiguo BATTERY_9V a BATTERY', () => {
    const legacy = {
      projectName: 'Circuito antiguo',
      nodes: [
        {
          id: 'battery',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'BATTERY_9V', voltage: 12 },
        },
      ],
      edges: [],
    };

    const parsed = parseSimulation(JSON.stringify(legacy));

    expect(parsed?.nodes[0].data.kind).toBe('BATTERY');
    expect(parsed?.nodes[0].data.voltage).toBe(12);
  });

  it('migra el tipo antiguo RESISTOR_1K a RESISTOR', () => {
    const legacy = {
      projectName: 'Circuito antiguo',
      nodes: [
        {
          id: 'resistor',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'RESISTOR_1K', resistance: 2200, tolerance: 5 },
        },
      ],
      edges: [],
    };

    const parsed = parseSimulation(JSON.stringify(legacy));

    expect(parsed?.nodes[0].data.kind).toBe('RESISTOR');
    expect(parsed?.nodes[0].data.resistance).toBe(2200);
    expect(parsed?.nodes[0].data.tolerance).toBe(5);
  });

  it('añade nivel y umbral por defecto a los vasos de agua antiguos', () => {
    const legacy = {
      projectName: 'Vaso antiguo',
      nodes: [
        {
          id: 'water',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'WATER_GLASS' },
        },
      ],
      edges: [],
    };

    const parsed = parseSimulation(JSON.stringify(legacy));

    expect(parsed?.nodes[0].data.nivelAgua).toBe(100);
    expect(parsed?.nodes[0].data.umbralAlarma).toBe(50);
  });

  it('conserva el nivel y el umbral del vaso de agua al guardar', () => {
    const withWater: SimulationSnapshot = {
      projectName: 'Sensor',
      nodes: [
        {
          id: 'water',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'WATER_GLASS', nivelAgua: 40, umbralAlarma: 30 },
        },
      ],
      edges: [],
    };

    const parsed = parseSimulation(serializeSimulation(withWater));

    expect(parsed?.nodes[0].data.nivelAgua).toBe(40);
    expect(parsed?.nodes[0].data.umbralAlarma).toBe(30);
  });

  it('rechaza cables que apuntan a componentes inexistentes', () => {
    const danglingEdge = {
      nodes: [
        {
          id: 'battery',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'BATTERY' },
        },
      ],
      edges: [{ id: 'e1', source: 'battery', target: 'missing' }],
    };

    expect(parseSimulation(JSON.stringify(danglingEdge))).toBeNull();
  });
});

describe('enlaces para compartir', () => {
  it('codifica y decodifica el circuito manteniendo tildes y caracteres especiales', () => {
    const shared: SimulationSnapshot = { ...snapshot, projectName: 'Circuito ñandú 9 V' };
    const encoded = encodeProjectForUrl(shared);

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeProjectFromUrl(encoded)).toEqual(shared);
  });

  it('devuelve null si el enlace no contiene un circuito válido', () => {
    expect(decodeProjectFromUrl('esto-no-es-un-circuito')).toBeNull();
  });
});

describe('persistencia en el editor', () => {
  beforeEach(() => {
    useEditorStore.setState({
      status: 'idle',
      simulation: null,
      messages: [],
      nodes: [],
      edges: [],
    });
  });

  it('importa un proyecto y limpia la selección', () => {
    useEditorStore.setState({
      nodes: [
        {
          id: 'led',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'LED' },
          selected: true,
        },
      ],
      status: 'running',
      simulation: {
        ledOn: true,
        buzzerOn: false,
        active: true,
        current: 0.01,
        flow: {},
      },
    });

    useEditorStore.getState().importProject(snapshot);

    const state = useEditorStore.getState();
    expect(state.projectName).toBe(snapshot.projectName);
    expect(state.nodes).toHaveLength(1);
    expect(state.nodes[0].selected).toBe(false);
    expect(state.edges).toHaveLength(1);
    expect(state.edges[0].selected).toBe(false);
    expect(state.edges[0].id).toBe('xy-edge__battery:positive-battery:negative');
    expect(state.status).toBe('idle');
    expect(state.simulation).toBeNull();
    expect(state.messages.at(-1)?.message).toContain('importado');
  });

  it('normaliza los IDs de forma determinista al importar dos veces el mismo proyecto', () => {
    const shared: SimulationSnapshot = {
      projectName: 'Determinista',
      nodes: [
        {
          id: 'battery',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'BATTERY' },
        },
      ],
      edges: [
        {
          id: 'viejo-b',
          source: 'battery',
          sourceHandle: 'negative',
          target: 'battery',
          targetHandle: 'positive',
        },
        {
          id: 'viejo-a',
          source: 'battery',
          sourceHandle: 'positive',
          target: 'battery',
          targetHandle: 'negative',
        },
      ],
    };

    useEditorStore.getState().importProject(shared);
    const firstIds = useEditorStore.getState().edges.map((edge) => edge.id);
    useEditorStore.getState().importProject(shared);
    const secondIds = useEditorStore.getState().edges.map((edge) => edge.id);

    expect(secondIds).toEqual(firstIds);
    expect(firstIds).toEqual([
      'xy-edge__battery:negative-battery:positive',
      'xy-edge__battery:positive-battery:negative',
    ]);
  });

  it('informa si IndexedDB no está disponible al guardar', async () => {
    vi.stubGlobal('indexedDB', undefined);

    const saved = await useEditorStore.getState().saveCurrentSimulation('Prueba');

    vi.unstubAllGlobals();

    expect(saved).toBe(false);
    expect(useEditorStore.getState().messages.at(-1)?.level).toBe('error');
  });

  it('informa si IndexedDB no está disponible al cargar', async () => {
    vi.stubGlobal('indexedDB', undefined);

    const loaded = await useEditorStore.getState().loadSavedSimulation('simulation-1');

    vi.unstubAllGlobals();

    expect(loaded).toBe(false);
    expect(useEditorStore.getState().messages.at(-1)?.level).toBe('error');
  });
});

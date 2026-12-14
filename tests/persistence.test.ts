import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSimulation, serializeSimulation } from '../src/storage/simulation-db';
import type { SimulationSnapshot } from '../src/storage/simulation-db';
import { useEditorStore } from '../src/store/editor-store';

const snapshot: SimulationSnapshot = {
  projectName: 'Circuito LED 9 V',
  nodes: [
    {
      id: 'battery',
      type: 'circuit',
      position: { x: 0, y: 0 },
      data: { kind: 'BATTERY_9V' },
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

import { beforeEach, describe, expect, it } from 'vitest';
import { EdgeChangeset } from '@xyflow/react';
import { useEditorStore } from '../src/store/editor-store';
import type { SimulationSnapshot } from '../src/storage/simulation-db';

function resetStore() {
  useEditorStore.setState({
    status: 'idle',
    simulation: null,
    messages: [],
    nodes: [],
    edges: [],
    projectName: '',
  });
}

function buildSeriesWithSpare() {
  const store = useEditorStore.getState();
  store.addComponent('BATTERY', { x: 0, y: 0 });
  store.addComponent('RESISTOR', { x: 220, y: 0 });
  store.addComponent('LED', { x: 440, y: 0 });
  store.addComponent('RESISTOR', { x: 220, y: 200 });

  const [battery, resistor, led] = useEditorStore.getState().nodes;
  const connect = useEditorStore.getState().onConnect;
  connect({
    source: battery.id,
    sourceHandle: 'positive',
    target: resistor.id,
    targetHandle: 'terminal1',
  });
  connect({
    source: resistor.id,
    sourceHandle: 'terminal2',
    target: led.id,
    targetHandle: 'anode',
  });
  connect({
    source: led.id,
    sourceHandle: 'cathode',
    target: battery.id,
    targetHandle: 'negative',
  });
  return { battery, resistor, led };
}

describe('integración editor + diagnósticos', () => {
  beforeEach(resetStore);

  it('muestra advertencias estructurales y del solucionador sin invalidar la simulación', () => {
    buildSeriesWithSpare();
    useEditorStore.getState().startSimulation();

    const state = useEditorStore.getState();
    expect(state.status).toBe('running');
    expect(state.simulation?.ledOn).toBe(true);
    expect(state.simulation?.current).toBeCloseTo(0.007, 5);
    expect(state.messages.some((message) => message.message.startsWith('Topología:'))).toBe(true);
    expect(state.messages.some((message) => message.message.startsWith('Solucionador:'))).toBe(
      true,
    );
    expect(state.messages.filter((message) => message.level === 'error')).toHaveLength(0);
    expect(state.messages.at(-1)?.message).toBe('LED encendido.');
  });

  it('muestra como error una fuente incompatible y detiene la simulación', () => {
    const store = useEditorStore.getState();
    store.addComponent('BATTERY', { x: 0, y: 0 });
    store.addComponent('BATTERY', { x: 0, y: 160 });
    store.addComponent('RESISTOR', { x: 260, y: 80 });

    const [b1, b2, resistor] = useEditorStore.getState().nodes;
    useEditorStore.getState().setVoltage(b2.id, 3);
    const connect = useEditorStore.getState().onConnect;
    connect({
      source: b1.id,
      sourceHandle: 'positive',
      target: b2.id,
      targetHandle: 'positive',
    });
    connect({
      source: b1.id,
      sourceHandle: 'negative',
      target: b2.id,
      targetHandle: 'negative',
    });
    connect({
      source: b1.id,
      sourceHandle: 'positive',
      target: resistor.id,
      targetHandle: 'terminal1',
    });
    connect({
      source: resistor.id,
      sourceHandle: 'terminal2',
      target: b1.id,
      targetHandle: 'negative',
    });

    useEditorStore.getState().startSimulation();

    const state = useEditorStore.getState();
    expect(state.status).toBe('stopped');
    expect(state.simulation?.active).toBe(false);
    expect(
      state.messages.some(
        (message) =>
          message.level === 'error' &&
          message.message.startsWith('Solucionador:') &&
          message.message.includes('incompatible'),
      ),
    ).toBe(true);
  });

  it('no conserva resultados obsoletos al modificar el circuito', () => {
    const { resistor } = buildSeriesWithSpare();
    useEditorStore.getState().startSimulation();
    expect(useEditorStore.getState().simulation?.current).toBeCloseTo(0.007, 5);

    useEditorStore.getState().setResistance(resistor.id, 2000);
    expect(useEditorStore.getState().simulation).toBeNull();
    expect(useEditorStore.getState().status).toBe('idle');

    useEditorStore.getState().startSimulation();
    expect(useEditorStore.getState().status).toBe('running');
    expect(useEditorStore.getState().simulation?.current).toBeCloseTo((9 - 2) / 2000, 5);

    const firstEdge = useEditorStore.getState().edges[0];
    useEditorStore
      .getState()
      .onEdgesChange(new EdgeChangeset([{ id: firstEdge.id, type: 'remove' }]));
    expect(useEditorStore.getState().simulation).toBeNull();
    expect(useEditorStore.getState().status).toBe('idle');
  });

  it('mantiene compatibilidad con proyectos importados y guardados', () => {
    const snapshot: SimulationSnapshot = {
      projectName: 'Proyecto guardado',
      nodes: [
        {
          id: 'battery',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'BATTERY' },
        },
        {
          id: 'resistor',
          type: 'circuit',
          position: { x: 220, y: 0 },
          data: { kind: 'RESISTOR' },
        },
        {
          id: 'led',
          type: 'circuit',
          position: { x: 440, y: 0 },
          data: { kind: 'LED' },
        },
      ],
      edges: [
        {
          id: 'xy-edge__battery:positive-resistor:terminal1',
          type: 'smoothstep',
          source: 'battery',
          sourceHandle: 'positive',
          target: 'resistor',
          targetHandle: 'terminal1',
        },
        {
          id: 'xy-edge__resistor:terminal2-led:anode',
          type: 'smoothstep',
          source: 'resistor',
          sourceHandle: 'terminal2',
          target: 'led',
          targetHandle: 'anode',
        },
        {
          id: 'xy-edge__led:cathode-battery:negative',
          type: 'smoothstep',
          source: 'led',
          sourceHandle: 'cathode',
          target: 'battery',
          targetHandle: 'negative',
        },
      ],
    };

    useEditorStore.getState().importProject(snapshot);
    useEditorStore.getState().startSimulation();

    const state = useEditorStore.getState();
    expect(state.projectName).toBe('Proyecto guardado');
    expect(state.status).toBe('running');
    expect(state.simulation?.ledOn).toBe(true);
    expect(state.simulation?.current).toBeCloseTo(0.007, 5);
    expect(state.messages.filter((message) => message.level === 'error')).toHaveLength(0);
  });
});

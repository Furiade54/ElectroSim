import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EdgeChangeset, NodeChangeset } from '@xyflow/react';
import { useEditorStore } from '../src/store/editor-store';

function buildSeriesCircuit() {
  const store = useEditorStore.getState();
  store.addComponent('BATTERY', { x: 0, y: 0 });
  store.addComponent('RESISTOR', { x: 200, y: 0 });
  store.addComponent('LED', { x: 400, y: 0 });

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

function buildReversedLedCircuit() {
  const store = useEditorStore.getState();
  store.addComponent('BATTERY', { x: 0, y: 0 });
  store.addComponent('RESISTOR', { x: 200, y: 0 });
  store.addComponent('LED', { x: 400, y: 0 });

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
    targetHandle: 'cathode',
  });
  connect({
    source: led.id,
    sourceHandle: 'anode',
    target: battery.id,
    targetHandle: 'negative',
  });

  return { battery, resistor, led };
}

describe('editor store', () => {
  beforeEach(() => {
    useEditorStore.setState({
      status: 'idle',
      simulation: null,
      messages: [],
      nodes: [],
      edges: [],
    });
  });

  it('informa de un error al simular con el lienzo vacío', () => {
    useEditorStore.getState().startSimulation();

    const state = useEditorStore.getState();
    expect(state.status).toBe('stopped');
    expect(state.simulation).toEqual({
      ledOn: false,
      buzzerOn: false,
      active: false,
      current: null,
      flow: {},
      actuators: {},
    });
    expect(state.messages.at(-1)?.level).toBe('error');
    expect(state.messages.at(-1)?.message).toContain('fuente');
  });

  it('enciende el LED con el circuito de referencia', () => {
    buildSeriesCircuit();
    useEditorStore.getState().startSimulation();

    const state = useEditorStore.getState();
    expect(state.status).toBe('running');
    expect(state.simulation?.ledOn).toBe(true);
    expect(state.simulation?.current).toBeCloseTo(0.007, 5);
    expect(Object.values(state.simulation?.flow ?? {})).toHaveLength(3);
    expect(Object.values(state.simulation?.flow ?? {}).every((direction) => direction === 'forward')).toBe(
      true,
    );
    expect(state.messages.at(-1)?.message).toBe('LED encendido.');
  });

  it('no repite la simulación si ya está en marcha', () => {
    buildSeriesCircuit();
    useEditorStore.getState().startSimulation();
    const messageCount = useEditorStore.getState().messages.length;

    useEditorStore.getState().startSimulation();

    expect(useEditorStore.getState().messages).toHaveLength(messageCount);
  });

  it('detecta la polaridad invertida del LED', () => {
    buildReversedLedCircuit();

    useEditorStore.getState().startSimulation();

    const state = useEditorStore.getState();
    expect(state.simulation?.ledOn).toBe(false);
    expect(state.messages.some((message) => message.message.includes('Polaridad invertida'))).toBe(
      true,
    );
  });

  it('corrige la polaridad invertida intercambiando los cables del LED', () => {
    const { battery, resistor, led } = buildReversedLedCircuit();
    useEditorStore.getState().startSimulation();

    const state = useEditorStore.getState();
    expect(state.simulation?.fix).toEqual({
      kind: 'invert-led',
      nodeId: led.id,
      label: 'Corregir polaridad',
    });

    useEditorStore.getState().applySimulationFix();

    const fixed = useEditorStore.getState();
    expect(fixed.status).toBe('running');
    expect(fixed.simulation?.ledOn).toBe(true);
    expect(fixed.simulation?.fix).toBeUndefined();
    expect(
      fixed.messages.some((message) => message.message.includes('Polaridad corregida')),
    ).toBe(true);
    expect(
      fixed.edges.some(
        (edge) =>
          edge.source === resistor.id &&
          edge.target === led.id &&
          edge.targetHandle === 'anode',
      ),
    ).toBe(true);
    expect(
      fixed.edges.some(
        (edge) =>
          edge.source === led.id &&
          edge.sourceHandle === 'cathode' &&
          edge.target === battery.id,
      ),
    ).toBe(true);
    // Los identificadores deben reflejar los terminales reales tras el intercambio.
    const intoLed = fixed.edges.find((edge) => edge.target === led.id)!;
    expect(intoLed.id).toBe(
      `xy-edge__${resistor.id}:terminal2-${led.id}:anode`,
    );
    const fromLed = fixed.edges.find((edge) => edge.source === led.id)!;
    expect(fromLed.id).toBe(
      `xy-edge__${led.id}:cathode-${battery.id}:negative`,
    );
  });

  it('genera identificadores únicos aunque se importen cables duplicados', () => {
    useEditorStore.setState({
      nodes: [
        {
          id: 'battery',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'BATTERY' },
        },
        {
          id: 'led',
          type: 'circuit',
          position: { x: 200, y: 0 },
          data: { kind: 'LED' },
        },
      ],
      edges: [],
    });

    useEditorStore.getState().importProject({
      projectName: 'Duplicados',
      nodes: [
        {
          id: 'battery',
          type: 'circuit',
          position: { x: 0, y: 0 },
          data: { kind: 'BATTERY' },
        },
        {
          id: 'led',
          type: 'circuit',
          position: { x: 200, y: 0 },
          data: { kind: 'LED' },
        },
      ],
      edges: [
        {
          id: 'viejo-1',
          type: 'smoothstep',
          source: 'battery',
          sourceHandle: 'positive',
          target: 'led',
          targetHandle: 'anode',
        },
        {
          id: 'viejo-2',
          type: 'smoothstep',
          source: 'battery',
          sourceHandle: 'positive',
          target: 'led',
          targetHandle: 'anode',
        },
      ],
    });

    const edges = useEditorStore.getState().edges;
    expect(edges[0].id).toBe('xy-edge__battery:positive-led:anode');
    expect(edges[1].id).toBe('xy-edge__battery:positive-led:anode~2');
  });

  it('detecta la falta de resistencia limitadora', () => {
    const store = useEditorStore.getState();
    store.addComponent('BATTERY', { x: 0, y: 0 });
    store.addComponent('LED', { x: 200, y: 0 });

    const [battery, led] = useEditorStore.getState().nodes;
    const connect = useEditorStore.getState().onConnect;
    connect({
      source: battery.id,
      sourceHandle: 'positive',
      target: led.id,
      targetHandle: 'anode',
    });
    connect({
      source: led.id,
      sourceHandle: 'cathode',
      target: battery.id,
      targetHandle: 'negative',
    });

    useEditorStore.getState().startSimulation();

    expect(
      useEditorStore
        .getState()
        .messages.some((message) => message.message.includes('resistencia limitadora')),
    ).toBe(true);
  });

  it('permite cambiar el valor de la resistencia y reinicia la simulación', () => {
    buildSeriesCircuit();
    useEditorStore.getState().startSimulation();

    const resistor = useEditorStore
      .getState()
      .nodes.find((node) => node.data.kind === 'RESISTOR');
    expect(resistor).toBeDefined();

    useEditorStore.getState().setResistance(resistor!.id, 2200);

    const state = useEditorStore.getState();
    expect(state.nodes.find((node) => node.id === resistor!.id)?.data.resistance).toBe(2200);
    expect(state.simulation).toBeNull();
    expect(state.status).toBe('idle');
    expect(state.messages.at(-1)?.message).toContain('2,2 kΩ');
  });

  it('detiene la simulación y apaga el LED', () => {
    buildSeriesCircuit();
    useEditorStore.getState().startSimulation();
    useEditorStore.getState().stopSimulation();

    const state = useEditorStore.getState();
    expect(state.status).toBe('stopped');
    expect(state.simulation).toBeNull();
    expect(state.messages.at(-1)?.level).toBe('warning');
  });

  it('no hace nada al detener una simulación inactiva', () => {
    useEditorStore.getState().stopSimulation();

    const state = useEditorStore.getState();
    expect(state.status).toBe('idle');
    expect(state.messages).toHaveLength(0);
  });

  it('añade componentes al lienzo en la posición indicada', () => {
    useEditorStore.getState().addComponent('LED', { x: 120, y: 80 });

    const state = useEditorStore.getState();
    expect(state.nodes).toHaveLength(1);
    expect(state.nodes[0]).toMatchObject({
      type: 'circuit',
      position: { x: 120, y: 80 },
      data: { kind: 'LED' },
    });
    expect(state.messages.at(-1)?.message).toContain('LED');
  });

  it('genera identificadores únicos para cada componente', () => {
    useEditorStore.getState().addComponent('BATTERY', { x: 0, y: 0 });
    useEditorStore.getState().addComponent('LED', { x: 0, y: 0 });

    const [first, second] = useEditorStore.getState().nodes;
    expect(first.id).not.toBe(second.id);
  });

  it('genera identificadores aunque no exista crypto.randomUUID', () => {
    vi.stubGlobal('crypto', {});
    try {
      useEditorStore.getState().addComponent('LED', { x: 0, y: 0 });
      useEditorStore.getState().addComponent('LED', { x: 0, y: 0 });

      const [first, second] = useEditorStore.getState().nodes;
      expect(first.id).not.toBe(second.id);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('conecta dos terminales con un cable', () => {
    const store = useEditorStore.getState();
    store.addComponent('BATTERY', { x: 0, y: 0 });
    store.addComponent('LED', { x: 200, y: 0 });

    const [battery, led] = useEditorStore.getState().nodes;
    useEditorStore.getState().onConnect({
      source: battery.id,
      sourceHandle: 'positive',
      target: led.id,
      targetHandle: 'anode',
    });

    const state = useEditorStore.getState();
    expect(state.edges).toHaveLength(1);
    expect(state.edges[0]).toMatchObject({
      source: battery.id,
      sourceHandle: 'positive',
      target: led.id,
      targetHandle: 'anode',
    });
    expect(state.edges[0].id).toBe(
      `xy-edge__${battery.id}:positive-${led.id}:anode`,
    );
    expect(state.messages.at(-1)?.level).toBe('success');
    expect(state.messages.at(-1)?.message).toContain('Ánodo');
  });

  it('permite varios cables en un mismo terminal', () => {
    const store = useEditorStore.getState();
    store.addComponent('BATTERY', { x: 0, y: 0 });
    store.addComponent('LED', { x: 200, y: 0 });
    store.addComponent('RESISTOR', { x: 400, y: 0 });

    const [battery, led, resistor] = useEditorStore.getState().nodes;
    useEditorStore.getState().onConnect({
      source: battery.id,
      sourceHandle: 'positive',
      target: led.id,
      targetHandle: 'anode',
    });
    useEditorStore.getState().onConnect({
      source: battery.id,
      sourceHandle: 'positive',
      target: resistor.id,
      targetHandle: 'terminal1',
    });

    const state = useEditorStore.getState();
    expect(state.edges).toHaveLength(2);
    expect(state.messages.at(-1)?.level).toBe('success');
  });

  it('libera el terminal al eliminar su cable', () => {
    buildSeriesCircuit();

    const firstEdge = useEditorStore.getState().edges[0];
    useEditorStore
      .getState()
      .onEdgesChange(new EdgeChangeset([{ id: firstEdge.id, type: 'remove' }]));

    expect(useEditorStore.getState().edges.some((edge) => edge.id === firstEdge.id)).toBe(false);

    const [battery, resistor] = useEditorStore.getState().nodes;
    useEditorStore.getState().onConnect({
      source: battery.id,
      sourceHandle: 'positive',
      target: resistor.id,
      targetHandle: 'terminal1',
    });

    expect(useEditorStore.getState().messages.at(-1)?.level).toBe('success');
  });

  it('elimina los cables conectados al borrar un componente', () => {
    const { resistor } = buildSeriesCircuit();
    useEditorStore.getState().startSimulation();

    useEditorStore
      .getState()
      .onNodesChange(new NodeChangeset([{ id: resistor.id, type: 'remove' }]));

    const state = useEditorStore.getState();
    expect(state.nodes.some((node) => node.id === resistor.id)).toBe(false);
    expect(
      state.edges.every(
        (edge) => edge.source !== resistor.id && edge.target !== resistor.id,
      ),
    ).toBe(true);
    expect(state.edges).toHaveLength(1);
    expect(state.simulation).toBeNull();
    expect(state.status).toBe('idle');
  });

  it('abre y cierra el interruptor en vivo sin detener la simulación', () => {
    const store = useEditorStore.getState();
    store.addComponent('BATTERY', { x: 0, y: 0 });
    store.addComponent('SWITCH', { x: 200, y: 0 });
    store.addComponent('RESISTOR', { x: 400, y: 0 });
    store.addComponent('LED', { x: 600, y: 0 });

    const [battery, interruptor, resistor, led] = useEditorStore.getState().nodes;
    const connect = useEditorStore.getState().onConnect;
    connect({
      source: battery.id,
      sourceHandle: 'positive',
      target: interruptor.id,
      targetHandle: 'terminal1',
    });
    connect({
      source: interruptor.id,
      sourceHandle: 'terminal2',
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

    useEditorStore.getState().toggleSwitch(interruptor.id);
    useEditorStore.getState().startSimulation();

    expect(useEditorStore.getState().status).toBe('running');
    expect(useEditorStore.getState().simulation?.ledOn).toBe(true);

    useEditorStore.getState().toggleSwitch(interruptor.id);

    let state = useEditorStore.getState();
    expect(state.status).toBe('running');
    expect(state.simulation?.active).toBe(true);
    expect(state.simulation?.ledOn).toBe(false);
    expect(state.simulation?.current).toBe(0);

    useEditorStore.getState().toggleSwitch(interruptor.id);

    state = useEditorStore.getState();
    expect(state.status).toBe('running');
    expect(state.simulation?.ledOn).toBe(true);
  });

  it('permite puentear un componente', () => {
    useEditorStore.getState().addComponent('LED', { x: 0, y: 0 });
    const [led] = useEditorStore.getState().nodes;

    useEditorStore.getState().onConnect({
      source: led.id,
      sourceHandle: 'anode',
      target: led.id,
      targetHandle: 'cathode',
    });

    expect(useEditorStore.getState().edges).toHaveLength(1);
    expect(useEditorStore.getState().messages.at(-1)?.level).toBe('success');
  });

  it('marca el componente que se está arrastrando desde la biblioteca', () => {
    useEditorStore.getState().setDraggingComponent('LED');
    expect(useEditorStore.getState().draggingComponent).toBe('LED');

    useEditorStore.getState().setDraggingComponent(null);
    expect(useEditorStore.getState().draggingComponent).toBeNull();
  });

  it('abre y cierra un interruptor', () => {
    useEditorStore.getState().addComponent('SWITCH', { x: 0, y: 0 });
    const [interruptor] = useEditorStore.getState().nodes;

    useEditorStore.getState().toggleSwitch(interruptor.id);
    expect(useEditorStore.getState().nodes[0].data.closed).toBe(true);
    expect(useEditorStore.getState().messages.at(-1)?.message).toBe('Interruptor cerrado.');

    useEditorStore.getState().toggleSwitch(interruptor.id);
    expect(useEditorStore.getState().nodes[0].data.closed).toBe(false);
    expect(useEditorStore.getState().messages.at(-1)?.message).toBe('Interruptor abierto.');
  });

  it('permite cambiar la resistencia del vaso de agua', () => {
    useEditorStore.getState().addComponent('WATER_GLASS', { x: 0, y: 0 });
    const [water] = useEditorStore.getState().nodes;

    useEditorStore.getState().setResistance(water.id, 4700);

    const state = useEditorStore.getState();
    expect(state.nodes[0].data.resistance).toBe(4700);
    expect(state.messages.at(-1)?.message).toContain('vaso de agua');
  });

  it('permite ajustar el nivel de agua y el umbral del vaso', () => {
    useEditorStore.getState().addComponent('WATER_GLASS', { x: 0, y: 0 });
    const [water] = useEditorStore.getState().nodes;
    expect(water.data.nivelAgua).toBe(100);
    expect(water.data.umbralAlarma).toBe(50);

    useEditorStore.getState().startSimulation();
    useEditorStore.getState().setWaterLevel(water.id, 30);
    expect(useEditorStore.getState().nodes[0].data.nivelAgua).toBe(30);
    expect(useEditorStore.getState().status).toBe('idle');
    expect(useEditorStore.getState().messages.at(-1)?.message).toContain('30 %');

    useEditorStore.getState().setAlarmThreshold(water.id, 25);
    expect(useEditorStore.getState().nodes[0].data.umbralAlarma).toBe(25);

    useEditorStore.getState().setWaterLevel(water.id, 150);
    expect(useEditorStore.getState().nodes[0].data.nivelAgua).toBe(100);
    useEditorStore.getState().setAlarmThreshold(water.id, -5);
    expect(useEditorStore.getState().nodes[0].data.umbralAlarma).toBe(0);
  });

  it('permite cambiar el voltaje de la pila', () => {
    useEditorStore.getState().addComponent('BATTERY', { x: 0, y: 0 });
    const [battery] = useEditorStore.getState().nodes;

    useEditorStore.getState().setVoltage(battery.id, 12);

    const state = useEditorStore.getState();
    expect(state.nodes[0].data.voltage).toBe(12);
    expect(state.status).toBe('idle');
    expect(state.messages.at(-1)?.message).toContain('12 V');
  });

  it('permite cambiar el color del LED', () => {
    useEditorStore.getState().addComponent('LED', { x: 0, y: 0 });
    const [led] = useEditorStore.getState().nodes;

    useEditorStore.getState().setLedColor(led.id, 'blue');

    const state = useEditorStore.getState();
    expect(state.nodes[0].data.ledColor).toBe('blue');
    expect(state.status).toBe('idle');
    expect(state.messages.at(-1)?.message).toContain('azul');
  });

  it('permite cambiar el color de un cable sin detener la simulación', () => {
    buildSeriesCircuit();
    useEditorStore.getState().startSimulation();

    const edge = useEditorStore.getState().edges[0];
    useEditorStore.getState().setEdgeColor(edge.id, 'red');

    const updated = useEditorStore.getState().edges.find((candidate) => candidate.id === edge.id);
    expect(updated?.data?.wireColor).toBe('red');
    expect(updated?.style).toMatchObject({ '--wire-color': '#ef4444' });
    expect(useEditorStore.getState().status).toBe('running');
  });

  it('voltea y rota un componente', () => {
    useEditorStore.getState().addComponent('LED', { x: 0, y: 0 });
    const [led] = useEditorStore.getState().nodes;

    useEditorStore.getState().flipComponent(led.id);
    expect(useEditorStore.getState().nodes[0].data.flipped).toBe(true);

    useEditorStore.getState().rotateComponent(led.id);
    expect(useEditorStore.getState().nodes[0].data.rotation).toBe(90);

    for (let step = 0; step < 3; step += 1) {
      useEditorStore.getState().rotateComponent(led.id);
    }
    expect(useEditorStore.getState().nodes[0].data.rotation).toBe(0);
  });

  it('no pega nada si no se copió ningún componente', () => {
    useEditorStore.getState().pasteNodes();
    expect(useEditorStore.getState().nodes).toHaveLength(0);
  });

  it('copia y pega el componente seleccionado con un nuevo identificador y desplazado', () => {
    useEditorStore.getState().addComponent('LED', { x: 100, y: 80 });
    const original = useEditorStore.getState().nodes[0];
    useEditorStore.setState({
      nodes: [{ ...original, selected: true, data: { ...original.data, ledColor: 'blue' } }],
    });

    expect(useEditorStore.getState().copySelectedNodes()).toBe(true);
    useEditorStore.getState().pasteNodes();

    const state = useEditorStore.getState();
    expect(state.nodes).toHaveLength(2);
    const pasted = state.nodes.find((node) => node.id !== original.id);
    expect(pasted).toBeDefined();
    expect(pasted?.id).not.toBe(original.id);
    expect(pasted?.data).toEqual({ kind: 'LED', ledColor: 'blue' });
    expect(pasted?.position).toEqual({ x: 140, y: 120 });
    expect(pasted?.selected).toBe(true);
    expect(state.nodes.find((node) => node.id === original.id)?.selected).toBe(false);
    expect(state.messages.at(-1)?.message).toContain('pegado');
  });

  it('limpia el lienzo eliminando componentes, cables y deteniendo la simulación', () => {
    buildSeriesCircuit();
    useEditorStore.getState().startSimulation();

    useEditorStore.getState().clearCircuit();

    const state = useEditorStore.getState();
    expect(state.nodes).toHaveLength(0);
    expect(state.edges).toHaveLength(0);
    expect(state.simulation).toBeNull();
    expect(state.status).toBe('idle');
    expect(state.messages.at(-1)?.level).toBe('warning');
  });

  it('selecciona un componente sin detener la simulación', () => {
    buildSeriesCircuit();
    useEditorStore.getState().startSimulation();
    const [battery, resistor] = useEditorStore.getState().nodes;

    useEditorStore.setState({
      nodes: useEditorStore
        .getState()
        .nodes.map((node) => ({ ...node, selected: node.id === battery.id })),
    });
    useEditorStore.getState().selectNode(resistor.id);

    const state = useEditorStore.getState();
    expect(state.nodes.find((node) => node.id === resistor.id)?.selected).toBe(true);
    expect(state.nodes.find((node) => node.id === battery.id)?.selected).toBe(false);
    expect(state.status).toBe('running');
  });

  it('permite al usuario nombrar el proyecto', () => {
    useEditorStore.setState({ projectName: '' });

    expect(useEditorStore.getState().projectName).toBe('');

    useEditorStore.getState().setProjectName('Mi amplificador');
    expect(useEditorStore.getState().projectName).toBe('Mi amplificador');
  });

  it('permite limpiar la consola', () => {
    useEditorStore.getState().startSimulation();
    useEditorStore.getState().clearConsole();

    expect(useEditorStore.getState().messages).toHaveLength(0);
  });
});

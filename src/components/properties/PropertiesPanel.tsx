import { ArrowLeftRight, Cable, RotateCw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { EdgeChangeset, NodeChangeset } from '@xyflow/react';
import {
  COMPONENT_BY_KIND,
  DEFAULT_POTENTIOMETER_POSITION,
  DEFAULT_POTENTIOMETER_RESISTANCE,
  DEFAULT_RESISTOR_POWER,
  DEFAULT_WATER_LEVEL,
  DEFAULT_WATER_THRESHOLD,
  describePin,
  findLedColor,
  isExtraResistive,
  effectiveResistance,
  isCapacitorKind,
  formatCapacitance,
  formatCurrentLimit,
  formatPower,
  formatResistance,
  formatVoltage,
  LED_COLORS,
} from '../../circuit/catalog';
import {
  DEFAULT_TOLERANCE,
  findTolerance,
  getResistorBands,
  RESISTOR_TOLERANCES,
} from '../../circuit/resistor-colors';
import { findWireColor, WIRE_COLORS } from '../../circuit/wires';
import { isElectrodeSubmerged } from '../../circuit/water-sensor';
import { COMPONENT_SYMBOLS } from '../library/component-symbols';
import { TemporalProperties } from './TemporalProperties';
import { useEditorStore } from '../../store/editor-store';

export function PropertiesPanel() {
  const selectedNode = useEditorStore((state) => state.nodes.find((node) => node.selected));
  const selectedEdge = useEditorStore((state) => state.edges.find((edge) => edge.selected));
  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);
  const setLedColor = useEditorStore((state) => state.setLedColor);
  const setTolerance = useEditorStore((state) => state.setTolerance);
  const toggleSwitch = useEditorStore((state) => state.toggleSwitch);
  const setSensorInput = useEditorStore(state => state.setSensorInput);
  const setPotentiometerPosition = useEditorStore((state) => state.setPotentiometerPosition);
  const setWaterLevel = useEditorStore((state) => state.setWaterLevel);
  const setAlarmThreshold = useEditorStore((state) => state.setAlarmThreshold);
  const onNodesChange = useEditorStore((state) => state.onNodesChange);
  const onEdgesChange = useEditorStore((state) => state.onEdgesChange);
  const setEdgeColor = useEditorStore((state) => state.setEdgeColor);
  const flipComponent = useEditorStore((state) => state.flipComponent);
  const rotateComponent = useEditorStore((state) => state.rotateComponent);

  const selectedLedColor = selectedNode ? findLedColor(selectedNode.data.ledColor) : null;
  const nodeKind = selectedNode?.data.kind;
  const temporal = useEditorStore(state=>!!state.simulation?.temporal);
  const measurement = useEditorStore(state => selectedNode ? state.simulation?.measurements?.[selectedNode.id] : undefined);
  const isSource = nodeKind === 'BATTERY' || nodeKind === 'POWER_SUPPLY';
  const isResistive =
    nodeKind === 'RESISTOR' ||
    nodeKind === 'WATER_GLASS' ||
    nodeKind === 'POTENTIOMETER' ||
    nodeKind === 'BUZZER' || isExtraResistive(nodeKind);
  const isPotentiometer = nodeKind === 'POTENTIOMETER';
  const potentiometerPosition = Math.min(
    1,
    Math.max(0, selectedNode?.data.position ?? DEFAULT_POTENTIOMETER_POSITION),
  );
  const potentiometerTotal =
    selectedNode?.data.resistance ?? DEFAULT_POTENTIOMETER_RESISTANCE;
  const selectedSwitchClosed = nodeKind === 'SWITCH' ? (selectedNode?.data.closed ?? false) : false;
  const waterLevel = Math.min(
    100,
    Math.max(0, selectedNode?.data.nivelAgua ?? DEFAULT_WATER_LEVEL),
  );
  const waterThreshold = Math.min(
    100,
    Math.max(0, selectedNode?.data.umbralAlarma ?? DEFAULT_WATER_THRESHOLD),
  );
  const waterPins = COMPONENT_BY_KIND.WATER_GLASS.pins;
  const surfaceOffset = waterPins.find((pin) => pin.id === 'surfaceLeft')?.offset ?? 0.5;
  const deepOffset = waterPins.find((pin) => pin.id === 'deepLeft')?.offset ?? 0.78;
  const surfaceSubmerged = isElectrodeSubmerged(surfaceOffset, waterLevel);
  const deepSubmerged = isElectrodeSubmerged(deepOffset, waterLevel);
  const sensorAlarm = waterLevel < waterThreshold;
  const selectedEdgeColor = selectedEdge ? findWireColor(selectedEdge.data?.wireColor) : null;
  const selectedTolerance =
    selectedNode && selectedNode.data.kind === 'RESISTOR'
      ? findTolerance(selectedNode.data.tolerance)
      : null;
  const selectedBands =
    selectedNode && selectedNode.data.kind === 'RESISTOR'
      ? getResistorBands(
          selectedNode.data.resistance ?? COMPONENT_BY_KIND.RESISTOR.resistance ?? 0,
          selectedTolerance?.value ?? DEFAULT_TOLERANCE,
        )
      : [];
  const nodesById = new Map(nodes.map((node) => [node.id, node]));

  const edgeSource = selectedEdge ? nodesById.get(selectedEdge.source) : undefined;
  const edgeTarget = selectedEdge ? nodesById.get(selectedEdge.target) : undefined;

  const connectedPins = new Set<string>();
  if (selectedNode) {
    for (const edge of edges) {
      if (edge.source === selectedNode.id && edge.sourceHandle) connectedPins.add(edge.sourceHandle);
      if (edge.target === selectedNode.id && edge.targetHandle) connectedPins.add(edge.targetHandle);
    }
  }

  return (
    <aside className="flex h-full w-full shrink-0 flex-col border-l border-slate-800 bg-slate-900/40 md:w-72">
      <div className="border-b border-slate-800 px-4 py-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Propiedades</h2>
        <p className="mt-0.5 text-[11px] text-slate-600">
          {selectedEdge ? 'Cable seleccionado' : 'Componente seleccionado'}
        </p>
      </div>

      {selectedNode ? (
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-md bg-slate-950 text-emerald-400 ring-1 ring-slate-800">
              {(() => {
                const Symbol = COMPONENT_SYMBOLS[selectedNode.data.kind];
                return <Symbol />;
              })()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-slate-200">
                {COMPONENT_BY_KIND[selectedNode.data.kind].name}
              </p>
              <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wide text-slate-600">
                {selectedNode.data.kind}
              </p>
            </div>
          </div>

          <dl className="space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-2">
              <dt className="text-slate-500">Identificador</dt>
              <dd className="truncate font-mono text-[10px] text-slate-400">{selectedNode.id}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-2">
              <dt className="text-slate-500">
                {isPotentiometer
                  ? 'Resistencia total'
                  : nodeKind === 'BUZZER'
                    ? 'Resistencia interna'
                    : isResistive
                      ? 'Valor'
                      : isSource
                        ? 'Voltaje'
                        : 'Especificación'}
              </dt>
              <dd className="text-right text-slate-400">
                {isResistive
                  ? formatResistance(
                      selectedNode.data.resistance ??
                        COMPONENT_BY_KIND[selectedNode.data.kind].resistance ??
                        0,
                    )
                  : isSource
                    ? formatVoltage(
                        selectedNode.data.voltage ??
                          COMPONENT_BY_KIND[selectedNode.data.kind].voltage ??
                          0,
                      )
                    : COMPONENT_BY_KIND[selectedNode.data.kind].spec}
              </dd>
            </div>
            {nodeKind === 'RESISTOR' && (
              <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-2">
                <dt className="text-slate-500">Potencia máx.</dt>
                <dd className="text-right text-slate-400">
                  {formatPower(
                    COMPONENT_BY_KIND.RESISTOR.maxPower ?? DEFAULT_RESISTOR_POWER,
                  )}
                </dd>
              </div>
            )}
            {nodeKind === 'POWER_SUPPLY' && (
              <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-2">
                <dt className="text-slate-500">Corriente máx.</dt>
                <dd className="text-right text-slate-400">
                  {formatCurrentLimit(
                    selectedNode.data.maxCurrent ??
                      COMPONENT_BY_KIND.POWER_SUPPLY.maxCurrent ??
                      0,
                  )}
                </dd>
              </div>
            )}
            {isCapacitorKind(nodeKind) && (
              <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-2">
                <dt className="text-slate-500">Capacitancia</dt>
                <dd className="text-right text-slate-400">
                  {formatCapacitance(
                    selectedNode.data.capacitance ??
                      COMPONENT_BY_KIND[selectedNode.data.kind].capacitance ??
                      0,
                  )}
                </dd>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">Posición</dt>
              <dd className="font-mono text-[10px] text-slate-400">
                {Math.round(selectedNode.position.x)}, {Math.round(selectedNode.position.y)} px
              </dd>
            </div>
          </dl>

          {measurement && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3">
              <p className="mb-2 text-xs font-medium text-emerald-300">{temporal?'Mediciones instantáneas':'Mediciones DC'}</p>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <dt className="text-slate-400">Tensión</dt><dd className="text-right font-mono">{measurement.voltage == null ? '—' : `${measurement.voltage.toFixed(3)} V`}</dd>
                <dt className="text-slate-400">Corriente</dt><dd className="text-right font-mono">{measurement.current == null ? '—' : `${(measurement.current * 1000).toFixed(3)} mA`}</dd>
                <dt className="text-slate-400">Potencia</dt><dd className="text-right font-mono">{measurement.power == null ? '—' : `${(measurement.power * 1000).toFixed(3)} mW`}</dd>
              </dl>
            </div>
          )}
          <TemporalProperties node={selectedNode}/>
          {(nodeKind === 'LDR' || nodeKind === 'NTC' || nodeKind === 'PTC') && (
            <div className="space-y-2 rounded-lg border border-slate-700 bg-slate-900 p-3">
              <div className="flex justify-between gap-1 text-xs text-slate-300">
                <label htmlFor="sensor-input">{nodeKind === 'LDR' ? 'Iluminación relativa' : 'Temperatura'}</label>
                <span className="font-mono text-emerald-300">{nodeKind === 'LDR'
                  ? `${selectedNode.data.lightLevel ?? 50}%` : `${selectedNode.data.temperature ?? 25} °C`}</span>
              </div>
              <input id="sensor-input" type="range" min={0} max={100} step={1}
                value={nodeKind === 'LDR' ? selectedNode.data.lightLevel ?? 50 : selectedNode.data.temperature ?? 25}
                onChange={event => setSensorInput(selectedNode.id, Number(event.target.value))}
                className="w-full accent-emerald-400" />
              <p className="text-xs text-slate-400">Resistencia efectiva: <strong className="text-slate-200">{formatResistance(effectiveResistance(selectedNode.data))}</strong></p>
              <p className="text-[11px] text-slate-500">Modelo educativo aproximado; ajusta la resistencia nominal en el lienzo ({nodeKind === 'LDR' ? 'al 50% de luz' : 'a 25 °C'}).</p>
            </div>
          )}
          {nodeKind === 'INDUCTOR' && <p className="text-xs leading-relaxed text-slate-400">Toca el valor del devanado en el lienzo para ajustar su resistencia. En modo Tiempo usa la inductancia y la resistencia del devanado; en AUTO DC estacionario solo utiliza la resistencia.</p>}
          {nodeKind === 'GROUND' && <p className="text-xs text-slate-400">Todos los símbolos GND comparten el mismo nodo. No es una fuente de alimentación.</p>}
          {nodeKind === 'POWER_SUPPLY' && (
            <p className="text-[10px] leading-relaxed text-slate-600">
              Doble clic sobre el voltaje o la corriente de la fuente en el lienzo para ajustarlos.
            </p>
          )}

          {nodeKind === 'WATER_GLASS' && selectedNode && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Estado del sensor
                </p>
                <div className="grid grid-cols-4 gap-1 rounded-md border border-slate-800 bg-slate-900 px-1.5 py-2 text-center text-[10px] leading-tight">
                  <div>
                    <p className="text-slate-500">Nivel</p>
                    <p className="font-mono text-slate-200">{Math.round(waterLevel)} %</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Superficie</p>
                    <p className={surfaceSubmerged ? 'text-sky-300' : 'text-slate-500'}>
                      {surfaceSubmerged ? 'Sumergida' : 'No sumergida'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Fondo</p>
                    <p className={deepSubmerged ? 'text-sky-300' : 'text-slate-500'}>
                      {deepSubmerged ? 'Sumergido' : 'No sumergido'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Estado</p>
                    <p className={sensorAlarm ? 'text-amber-300' : 'text-emerald-300'}>
                      {sensorAlarm ? 'Alarma' : 'Normal'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <span>Nivel de agua</span>
                  <span className="font-mono text-sky-300">{Math.round(waterLevel)} %</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(waterLevel)}
                  onChange={(event) => setWaterLevel(selectedNode.id, Number(event.target.value))}
                  aria-label="Nivel de agua"
                  className="w-full accent-sky-500"
                />
                <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                  <span>0 %</span>
                  <span>100 %</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  <span>Umbral de detección</span>
                  <span className="font-mono text-amber-300">{Math.round(waterThreshold)} %</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(waterThreshold)}
                  onChange={(event) =>
                    setAlarmThreshold(selectedNode.id, Number(event.target.value))
                  }
                  aria-label="Umbral de detección de nivel bajo"
                  className="w-full accent-amber-500"
                />
                <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                  <span>0 %</span>
                  <span>100 %</span>
                </div>
              </div>

              <p className="text-[10px] leading-relaxed text-slate-600">
                El sensor conduce si el nivel alcanza el umbral y hay dos electrodos sumergidos. La
                resistencia depende de la profundidad de los electrodos y del nivel; doble clic
                sobre el valor en el lienzo ajusta la resistencia base.
              </p>
            </div>
          )}

          {isCapacitorKind(nodeKind) && (
            <p className="text-[10px] leading-relaxed text-slate-600">
              Doble clic sobre el valor para ajustar la capacitancia; se admiten formatos como
              «100uF» o «0,1mF». En corriente continua el capacitor se carga y después bloquea el
              paso de la corriente.
            </p>
          )}

          {nodeKind === 'BUZZER' && (
            <p className="text-[10px] leading-relaxed text-slate-600">
              Doble clic sobre el valor para ajustar su resistencia interna. Suena si recibe al
              menos 1 mA (máximo 30 mA). Puede conectarse solo entre el positivo y el negativo, o
              en serie con un LED.
            </p>
          )}

          {isPotentiometer && selectedNode && (
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Cursor
              </p>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(potentiometerPosition * 100)}
                onChange={(event) =>
                  setPotentiometerPosition(selectedNode.id, Number(event.target.value) / 100)
                }
                aria-label="Posición del cursor del potenciómetro"
                className="w-full accent-emerald-500"
              />
              <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                <span>0 %</span>
                <span className="text-emerald-400">
                  {Math.round(potentiometerPosition * 100)} %
                </span>
                <span>100 %</span>
              </div>
              <dl className="space-y-1 text-[11px]">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Extremo 1 → cursor</dt>
                  <dd className="text-slate-400">
                    {formatResistance(Math.round(potentiometerTotal * potentiometerPosition))}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Cursor → extremo 2</dt>
                  <dd className="text-slate-400">
                    {formatResistance(
                      Math.round(potentiometerTotal * (1 - potentiometerPosition)),
                    )}
                  </dd>
                </div>
              </dl>
              <p className="text-[10px] leading-relaxed text-slate-600">
                Conecta dos terminales para usarlo como resistencia variable: el cursor (W) con un
                extremo. Doble clic sobre el valor para ajustar la resistencia total.
              </p>
            </div>
          )}

          {nodeKind === 'SWITCH' && (
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Estado
              </p>
              <div className="flex items-center justify-center py-1">
                <button
                  type="button"
                  role="switch"
                  aria-checked={selectedSwitchClosed}
                  aria-label={selectedSwitchClosed ? 'Apagar interruptor' : 'Encender interruptor'}
                  onClick={() => toggleSwitch(selectedNode.id)}
                  className={`relative flex h-7 w-20 items-center rounded-full border text-[11px] font-bold uppercase tracking-wide transition-colors ${
                    selectedSwitchClosed
                      ? 'border-emerald-600/50 bg-emerald-300 text-emerald-950'
                      : 'border-slate-500/50 bg-slate-300 text-slate-700'
                  }`}
                >
                  <span className={`px-2.5 ${selectedSwitchClosed ? '' : 'ml-auto'}`}>
                    {selectedSwitchClosed ? 'ON' : 'OFF'}
                  </span>
                  <span
                    className={`absolute top-1/2 size-6 -translate-y-1/2 rounded-full border border-black/10 bg-white shadow-md transition-all ${
                      selectedSwitchClosed ? 'right-0.5' : 'left-0.5'
                    }`}
                  />
                </button>
              </div>
              <p className="text-[10px] leading-relaxed text-slate-600">
                {selectedSwitchClosed
                  ? 'Cerrado: el circuito puede conducir.'
                  : 'Abierto: la corriente no pasa.'}
              </p>
            </div>
          )}

          {selectedNode.data.kind === 'RESISTOR' && selectedTolerance && (
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Tolerancia
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {RESISTOR_TOLERANCES.map((option) => {
                  const active = option.value === selectedTolerance.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setTolerance(selectedNode.id, option.value)}
                      aria-pressed={active}
                      className={`rounded-md border px-1 py-1.5 text-[11px] font-medium transition ${
                        active
                          ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300'
                          : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 rounded-md border border-slate-800 bg-slate-900 px-2.5 py-2">
                <div
                  className="flex h-3 w-16 items-stretch overflow-hidden rounded-[3px] ring-1 ring-black/50"
                  style={{ backgroundColor: '#d8c9a3' }}
                >
                  {selectedBands.map((band, index) => (
                    <span
                      key={`${band.name}-${index}`}
                      className="h-full shrink-0"
                      style={{
                        backgroundColor: band.color,
                        width: index < 2 ? 4 : 5,
                        marginLeft: index === 0 ? 5 : index === 2 ? 8 : index === 3 ? 'auto' : 2,
                        marginRight: index === 3 ? 5 : undefined,
                      }}
                    />
                  ))}
                </div>
                <p className="text-[10px] leading-tight text-slate-500">
                  {selectedBands.map((band) => band.name).join(' · ')}
                </p>
              </div>
            </div>
          )}

          {selectedNode.data.kind === 'LED' && selectedLedColor && (
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Color del LED
              </p>
              <div className="flex items-center gap-2">
                {LED_COLORS.map((option) => {
                  const active = option.id === selectedLedColor.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setLedColor(selectedNode.id, option.id)}
                      title={option.name}
                      aria-label={`Color ${option.name}`}
                      aria-pressed={active}
                      className={`size-6 rounded-full border-2 transition ${
                        active
                          ? 'border-emerald-400 ring-2 ring-emerald-500/20'
                          : 'border-slate-700 hover:border-slate-500'
                      }`}
                      style={{ backgroundColor: option.color }}
                    />
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-600">
                {selectedLedColor.name} · Vf ≈{' '}
                {selectedLedColor.forwardVoltage.toFixed(1).replace('.', ',')} V · Imáx{' '}
                {Math.round((COMPONENT_BY_KIND.LED.maxCurrent ?? 0) * 1000)} mA
              </p>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Orientación
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => flipComponent(selectedNode.id)}
                title="Espejo de izquierda a derecha"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
              >
                <ArrowLeftRight className="size-3.5" />
                Espejo
              </button>
              <button
                type="button"
                onClick={() => rotateComponent(selectedNode.id)}
                title="Rotar 90° en sentido horario"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
              >
                <RotateCw className="size-3.5" />
                Rotar 90°
              </button>
            </div>
            <p className="text-[10px] text-slate-600">
              Rotación {selectedNode.data.rotation ?? 0}° ·{' '}
              {selectedNode.data.flipped ? 'Espejo' : 'Normal'}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Terminales
            </p>
            {COMPONENT_BY_KIND[selectedNode.data.kind].pins.map((pin) => {
              const connected = connectedPins.has(pin.id);
              const submerged =
                nodeKind === 'WATER_GLASS'
                  ? isElectrodeSubmerged(pin.offset ?? 0.5, waterLevel)
                  : null;
              return (
                <div
                  key={pin.id}
                  className="flex items-center justify-between rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="grid size-5 place-items-center rounded bg-slate-950 font-mono text-[10px] font-semibold text-slate-400 ring-1 ring-slate-800">
                      {pin.shortLabel}
                    </span>
                    <div>
                      <span className="text-[11px] text-slate-300">{pin.label}</span>
                      {submerged !== null && (
                        <p
                          className={`text-[9px] leading-none ${
                            submerged ? 'text-sky-300' : 'text-slate-600'
                          }`}
                        >
                          {submerged ? 'Sumergido' : 'Fuera del agua'}
                        </p>
                      )}
                    </div>
                  </div>
                  <span
                    className={`flex items-center gap-1.5 text-[10px] ${
                      connected ? 'text-emerald-400' : 'text-slate-600'
                    }`}
                  >
                    <span
                      className={`size-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-slate-600'}`}
                    />
                    {connected ? 'Conectado' : 'Sin conectar'}
                  </span>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onNodesChange(new NodeChangeset([{ id: selectedNode.id, type: 'remove' }]))}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-[11px] font-medium text-red-300 transition hover:border-red-500/50 hover:bg-red-500/20"
          >
            <Trash2 className="size-3.5" />
            Eliminar componente
          </button>
        </div>
      ) : selectedEdge && selectedEdgeColor ? (
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3">
            <div
              className="grid size-10 shrink-0 place-items-center rounded-md bg-slate-950 ring-1 ring-slate-800"
              style={{ color: selectedEdgeColor.color }}
            >
              <Cable className="size-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-slate-200">Cable</p>
              <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wide text-slate-600">
                {selectedEdgeColor.name}
              </p>
            </div>
          </div>

          <dl className="space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-2">
              <dt className="shrink-0 text-slate-500">Desde</dt>
              <dd className="truncate text-right text-slate-400">
                {edgeSource ? describePin(edgeSource, selectedEdge.sourceHandle) : 'Componente eliminado'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="shrink-0 text-slate-500">Hasta</dt>
              <dd className="truncate text-right text-slate-400">
                {edgeTarget ? describePin(edgeTarget, selectedEdge.targetHandle) : 'Componente eliminado'}
              </dd>
            </div>
          </dl>

          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Color del cable
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {WIRE_COLORS.map((option) => {
                const active = option.id === selectedEdgeColor.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setEdgeColor(selectedEdge.id, option.id)}
                    title={option.name}
                    aria-label={`Color ${option.name}`}
                    aria-pressed={active}
                    className={`size-6 rounded-full border-2 transition ${
                      active
                        ? 'border-emerald-400 ring-2 ring-emerald-500/20'
                        : 'border-slate-700 hover:border-slate-500'
                    }`}
                    style={{ backgroundColor: option.color }}
                  />
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onEdgesChange(new EdgeChangeset([{ id: selectedEdge.id, type: 'remove' }]))}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-[11px] font-medium text-red-300 transition hover:border-red-500/50 hover:bg-red-500/20"
          >
            <Trash2 className="size-3.5" />
            Eliminar cable
          </button>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <div className="grid size-10 place-items-center rounded-full border border-slate-800 bg-slate-900 text-slate-600">
            <SlidersHorizontal className="size-4" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-400">Ningún componente seleccionado</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
              Selecciona un componente del lienzo para consultar sus propiedades eléctricas.
            </p>
          </div>
        </div>
      )}

      <div className="border-t border-slate-800 px-4 py-2.5">
        <p className="font-mono text-[10px] text-slate-600">ElectroSim v0.3.0 · DC / AC</p>
      </div>
    </aside>
  );
}

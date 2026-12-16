import { memo, useEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Handle, NodeChangeset, Position, useUpdateNodeInternals } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import {
  COMPONENT_BY_KIND,
  TEMPORAL_KINDS,
  DEFAULT_CAPACITANCE,
  DEFAULT_POTENTIOMETER_POSITION,
  DEFAULT_WATER_LEVEL,
  DEFAULT_WATER_THRESHOLD,
  findLedColor,
  isCapacitorKind,
  isExtraResistive,
  effectiveResistance,
  formatCapacitance,
  formatCurrentLimit,
  formatResistance,
  formatVoltage,
  parseCapacitance,
  parseCurrent,
  parseResistance,
  parseVoltage,
  resolvePinSide,
} from '../../circuit/catalog';
import type { PinDefinition, VisualPinSide } from '../../circuit/catalog';
import { DEFAULT_TOLERANCE, getResistorBands } from '../../circuit/resistor-colors';
import { clampWaterPercent, isElectrodeSubmerged } from '../../circuit/water-sensor';
import { COMPONENT_SYMBOLS, WaterGlassLevelSymbol } from '../library/component-symbols';
import { useEditorStore } from '../../store/editor-store';
import type { CircuitNode } from '../../types';

const POSITION_BY_SIDE: Record<VisualPinSide, Position> = {
  left: Position.Left,
  right: Position.Right,
  top: Position.Top,
  bottom: Position.Bottom,
};

const LABEL_POSITION_CLASS: Record<VisualPinSide, string> = {
  left: 'left-2 top-1/2 -translate-y-1/2',
  right: 'right-2 top-1/2 -translate-y-1/2',
  top: '-top-3 left-1/2 -translate-x-1/2',
  bottom: '-bottom-3 left-1/2 -translate-x-1/2',
};

type EditableField = 'resistance' | 'voltage' | 'current' | 'capacitance';

/** Desplazamiento visual del pin a lo largo de su lado, ya aplicada la rotación. */
function resolvePinOffset(pin: PinDefinition, rotation: number): number | undefined {
  if (pin.offset === undefined) return undefined;
  const steps = ((Math.round(rotation / 90) % 4) + 4) % 4;
  return steps === 1 || steps === 2 ? 1 - pin.offset : pin.offset;
}

function CircuitNodeView({ id, data, selected }: NodeProps<CircuitNode>) {
  const modelState = useEditorStore(state => state.simulation?.temporal?.states[id]);
  const brightness = useEditorStore(state => state.simulation?.temporal?.brightness[id] ?? 0);
  const ledOn = useEditorStore((state) => state.simulation?.actuators?.[id]?.on ?? false);
  const buzzerOn = useEditorStore((state) => state.simulation?.actuators?.[id]?.on ?? false);
  const setResistance = useEditorStore((state) => state.setResistance);
  const setVoltage = useEditorStore((state) => state.setVoltage);
  const setMaxCurrent = useEditorStore((state) => state.setMaxCurrent);
  const toggleSwitch = useEditorStore((state) => state.toggleSwitch);
  const setPotentiometerPosition = useEditorStore((state) => state.setPotentiometerPosition);
  const setCapacitance = useEditorStore((state) => state.setCapacitance);
  const log = useEditorStore((state) => state.log);
  const selectNode = useEditorStore((state) => state.selectNode);
  const copySelectedNodes = useEditorStore((state) => state.copySelectedNodes);
  const pasteNodes = useEditorStore((state) => state.pasteNodes);
  const onNodesChange = useEditorStore((state) => state.onNodesChange);
  const updateNodeInternals = useUpdateNodeInternals();

  const definition = COMPONENT_BY_KIND[data.kind];
  const Symbol = COMPONENT_SYMBOLS[data.kind];
  const isLed = data.kind === 'LED' || data.kind === 'LED_STRIP';
  const isLamp = data.kind === 'LAMP';
  const isWideChip = definition.pins.length >= 5;
  const isLit = isLed && ledOn;
  const isResistor = data.kind === 'RESISTOR';
  const isWater = data.kind === 'WATER_GLASS';
  const isPotentiometer = data.kind === 'POTENTIOMETER';
  const isCapacitor = isCapacitorKind(data.kind);
  const isBuzzer = data.kind === 'BUZZER';
  const isResistive = isResistor || isWater || isPotentiometer || isBuzzer || isExtraResistive(data.kind);
  const isBattery = data.kind === 'BATTERY';
  const isPowerSupply = data.kind === 'POWER_SUPPLY';
  const isSwitch = data.kind === 'SWITCH';
  const isClosed = data.closed ?? false;
  const resistance = data.resistance ?? definition.resistance ?? 0;
  const potentiometerPosition = data.position ?? DEFAULT_POTENTIOMETER_POSITION;
  const capacitance = data.capacitance ?? definition.capacitance ?? DEFAULT_CAPACITANCE;
  const voltage = data.voltage ?? definition.voltage ?? 0;
  const maxCurrent = data.maxCurrent ?? definition.maxCurrent ?? 0;
  const ledColor = findLedColor(data.ledColor);
  const flipped = data.flipped ?? false;
  const rotation = data.rotation ?? 0;
  const waterLevel = isWater ? clampWaterPercent(data.nivelAgua ?? DEFAULT_WATER_LEVEL) : 100;
  const waterThreshold = isWater
    ? clampWaterPercent(data.umbralAlarma ?? DEFAULT_WATER_THRESHOLD)
    : DEFAULT_WATER_THRESHOLD;
  const submergedPinIds = new Set(
    isWater
      ? definition.pins
          .filter((pin) => isElectrodeSubmerged(pin.offset ?? 0.5, waterLevel))
          .map((pin) => pin.id)
      : [],
  );
  const bands = isResistor
    ? getResistorBands(resistance, data.tolerance ?? DEFAULT_TOLERANCE)
    : [];
  const bandLabel = bands.map((band) => band.name).join(', ');

  const symbolStyle: CSSProperties = {
    transform: `rotate(${rotation}deg) scaleX(${flipped ? -1 : 1})`,
  };
  if (isLed) {
    symbolStyle.color = ledColor.color;
    if (isLit) symbolStyle.filter = `drop-shadow(0 0 10px ${ledColor.color})`;
    else symbolStyle.opacity = 0.55;
  }

  if (isLamp) {
    symbolStyle.color=brightness>.02?'#fbbf24':'#94a3b8';
    symbolStyle.filter=brightness>.02?`drop-shadow(0 0 ${6+brightness*18}px #fbbf24)`:'none';
    symbolStyle.opacity=.5+brightness*.5;
  }

  const [editingField, setEditingField] = useState<EditableField | null>(null);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const skipCommit = useRef(false);
  const tapStart = useRef<{ x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => updateNodeInternals(id));
    return () => cancelAnimationFrame(frame);
  }, [id, flipped, rotation, updateNodeInternals]);

  useEffect(() => {
    if (editingField === null) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editingField]);

  const startEditing = (field: EditableField, value: string) => {
    setDraft(value);
    skipCommit.current = false;
    setEditingField(field);
  };

  const editableField: EditableField | null = isResistive
    ? 'resistance'
    : isBattery || isPowerSupply
      ? 'voltage'
      : isCapacitor
        ? 'capacitance'
        : null;

  const editableText =
    editableField === 'resistance'
      ? formatResistance(resistance)
      : editableField === 'voltage'
        ? formatVoltage(voltage)
        : editableField === 'capacitance'
          ? formatCapacitance(capacitance)
          : '';

  useEffect(() => {
    if (!menu) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(null);
    };
    const handleScrollOrWheel = () => setMenu(null);
    const handleContextMenu = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('wheel', handleScrollOrWheel, true);
    window.addEventListener('contextmenu', handleContextMenu);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('wheel', handleScrollOrWheel, true);
      window.removeEventListener('contextmenu', handleContextMenu);
    };
  }, [menu]);

  const openMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea')) return;
    event.preventDefault();
    event.stopPropagation();
    selectNode(id);
    setMenu({ x: event.clientX, y: event.clientY });
  };

  const commit = () => {
    if (skipCommit.current) {
      skipCommit.current = false;
      setEditingField(null);
      return;
    }

    if (editingField === 'resistance' && isResistive) {
      const parsed = parseResistance(draft);
      if (parsed === null) {
        log('warning', `Valor de resistencia no válido: «${draft}».`);
      } else if (parsed !== resistance) {
        setResistance(id, parsed);
      }
    } else if (editingField === 'voltage' && (isBattery || isPowerSupply)) {
      const parsed = parseVoltage(draft);
      if (parsed === null) {
        log('warning', `Voltaje no válido: «${draft}».`);
      } else if (parsed !== voltage) {
        setVoltage(id, parsed);
      }
    } else if (editingField === 'current' && isPowerSupply) {
      const parsed = parseCurrent(draft);
      if (parsed === null) {
        log('warning', `Corriente no válida: «${draft}».`);
      } else if (parsed !== maxCurrent) {
        setMaxCurrent(id, parsed);
      }
    } else if (editingField === 'capacitance' && isCapacitor) {
      const parsed = parseCapacitance(draft);
      if (parsed === null) {
        log('warning', `Capacitancia no válida: «${draft}».`);
      } else if (parsed !== capacitance) {
        setCapacitance(id, parsed);
      }
    }
    setEditingField(null);
  };

  const renderValue = (field: EditableField, text: string, label: string) =>
    editingField === field ? (
      <input
        ref={inputRef}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            skipCommit.current = true;
            event.currentTarget.blur();
          }
        }}
        aria-label={label}
        className="nodrag nopan nowheel w-full rounded border border-emerald-500/50 bg-slate-950 px-1 py-0.5 text-center font-mono text-[10px] text-slate-100 outline-none"
      />
    ) : (
      <p
        onDoubleClick={(event) => {
          event.stopPropagation();
          startEditing(field, text);
        }}
        onPointerDown={(event) => {
          if (event.pointerType === 'touch') {
            tapStart.current = { x: event.clientX, y: event.clientY };
          }
        }}
        onPointerUp={(event) => {
          if (event.pointerType !== 'touch') return;
          const start = tapStart.current;
          tapStart.current = null;
          if (!start) return;
          const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
          if (moved > 8) return;
          event.stopPropagation();
          startEditing(field, text);
        }}
        title={`Doble clic para cambiar ${label.toLowerCase()}`}
        className="cursor-pointer rounded px-1 font-mono text-[10px] leading-none text-slate-500 transition hover:text-slate-300"
      >
        {text}
      </p>
    );

  const handleDelete = () => {
    setMenu(null);
    onNodesChange(new NodeChangeset([{ id, type: 'remove' }]));
  };

  const handleCopy = () => {
    if (copySelectedNodes()) pasteNodes();
    setMenu(null);
  };

  const handleEdit = () => {
    if (!editableField) return;
    setMenu(null);
    startEditing(editableField, editableText);
  };

  return (
    <>
    <div
      onContextMenu={openMenu}
      className={`relative flex ${isWideChip?'w-52 min-h-36 px-14 justify-center':'w-32 px-5'} flex-col items-center gap-1.5 rounded-lg border bg-slate-900 py-3 shadow-lg transition ${
        selected ? 'border-emerald-400 ring-2 ring-emerald-500/20' : 'border-slate-700 hover:border-slate-600'
      }`}
    >
      {definition.pins.map((pin) => {
        const side = resolvePinSide(pin, flipped, rotation);
        const offset = resolvePinOffset(pin, rotation);
        const isVerticalSide = side === 'left' || side === 'right';
        const style =
          offset === undefined
            ? undefined
            : isVerticalSide
              ? { top: `${offset * 100}%` }
              : { left: `${offset * 100}%` };
        const submerged = isWater && submergedPinIds.has(pin.id);
        return (
          <Handle
            key={pin.id}
            id={pin.id}
            type="source"
            position={POSITION_BY_SIDE[side]}
            title={`${pin.label} (${pin.shortLabel})${
              isWater ? (submerged ? ' · sumergido' : ' · fuera del agua') : ''
            }`}
            style={style}
            className={`!size-4 !border-2 !border-slate-950 transition-colors hover:!bg-emerald-400  ${
              submerged ? '!bg-sky-400' : '!bg-slate-400'
            }`}
          />
        );
      })}

      {definition.pins.map((pin) => {
        const side = resolvePinSide(pin, flipped, rotation);
        const offset = resolvePinOffset(pin, rotation);
        const isVerticalSide = side === 'left' || side === 'right';
        const style =
          offset === undefined
            ? undefined
            : isVerticalSide
              ? { top: `${offset * 100}%` }
              : { left: `${offset * 100}%` };
        return (
          <span
            key={`${pin.id}-label`}
            style={style}
            className={`pointer-events-none absolute font-mono text-[10px] font-semibold ${
              isWater && submergedPinIds.has(pin.id) ? 'text-sky-300' : 'text-slate-500'
            } ${LABEL_POSITION_CLASS[side]}`}
          >
            {pin.shortLabel}
          </span>
        );
      })}

      {isWater ? (
        <div style={symbolStyle} className="text-sky-400">
          <WaterGlassLevelSymbol
            level={waterLevel}
            threshold={waterThreshold}
            submergedPins={submergedPinIds}
          />
        </div>
      ) : (
        <div
          style={symbolStyle}
          className={
            isLed
              ? undefined
              : isSwitch && !isClosed
                ? 'text-slate-500'
                : isBuzzer && buzzerOn
                  ? 'animate-pulse text-amber-300'
                  : 'text-emerald-400'
          }
        >
          <Symbol />
        </div>
      )}

      <p className="text-center text-[11px] font-medium leading-tight text-slate-200">{definition.name}</p>

      {TEMPORAL_KINDS.has(data.kind) && !isLed && (
        <p className="text-center font-mono text-[10px] text-slate-400">
          {data.kind==='AC_SOURCE'?`${voltage} V RMS · ${data.frequency??definition.frequency} Hz`:
           data.kind==='PULSE_SOURCE'?`${voltage} V · ${data.frequency??definition.frequency} Hz`:
           data.kind==='LAMP'?`${voltage} V · ${data.ratedPower??definition.ratedPower} W`:
           data.kind==='DIAC'?`Vbo ${data.breakover??definition.breakover} V`:modelState??'Modelo temporal'}
        </p>
      )}
      {isLamp && <p className="font-mono text-[10px] text-amber-300">{Math.round(brightness*100)} % brillo</p>}
      {data.kind === 'GROUND' && <p className="font-mono text-[10px] text-emerald-300">0 V</p>}
      {definition.forwardVoltage !== undefined && !isLed && (
        <p className="text-[10px] text-slate-400">Vf {formatVoltage(definition.forwardVoltage)}{definition.breakdownVoltage ? ` · Vz ${formatVoltage(definition.breakdownVoltage)}` : ''}</p>
      )}
      {isWater && (
        <p className="font-mono text-[10px] leading-none text-sky-300/80">
          Nivel {Math.round(waterLevel)} %
        </p>
      )}

      {isLed && (
        <p
          className="font-mono text-[10px] leading-none"
          style={{ color: ledColor.color, opacity: 0.85 }}
        >
          {ledColor.name}
        </p>
      )}

      {isSwitch && (
        <button
          type="button"
          role="switch"
          aria-checked={isClosed}
          aria-label={isClosed ? 'Apagar interruptor' : 'Encender interruptor'}
          onClick={(event) => {
            event.stopPropagation();
            toggleSwitch(id);
          }}
          title={isClosed ? 'Apagar interruptor' : 'Encender interruptor'}
          className={`nodrag nopan relative flex h-6 w-16 items-center rounded-full border text-[10px] font-bold uppercase tracking-wide transition-colors ${
            isClosed
              ? 'border-emerald-600/50 bg-emerald-300 text-emerald-950'
              : 'border-slate-500/50 bg-slate-300 text-slate-700'
          }`}
        >
          <span className={`px-2 ${isClosed ? '' : 'ml-auto'}`}>{isClosed ? 'ON' : 'OFF'}</span>
          <span
            className={`absolute top-1/2 size-5 -translate-y-1/2 rounded-full border border-black/10 bg-white shadow-md transition-all ${
              isClosed ? 'right-0.5' : 'left-0.5'
            }`}
          />
        </button>
      )}

      {isResistive &&
        renderValue(
          'resistance',
          formatResistance(resistance),
          isWater
            ? 'Resistencia del agua'
            : isPotentiometer
              ? 'Resistencia total del potenciómetro'
              : isBuzzer
                ? 'Resistencia interna del zumbador'
                : 'Valor de la resistencia',
        )}

      {(data.kind === 'LDR' || data.kind === 'NTC' || data.kind === 'PTC') && (
        <p className="text-center text-[10px] leading-tight text-emerald-300">R efectiva: {formatResistance(effectiveResistance(data))}</p>
      )}
      {isPotentiometer && (
        <div className="flex w-full flex-col items-center gap-0.5">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(potentiometerPosition * 100)}
            onChange={(event) => setPotentiometerPosition(id, Number(event.target.value) / 100)}
            onClick={(event) => event.stopPropagation()}
            aria-label="Posición del cursor del potenciómetro"
            className="nodrag nopan nowheel w-full accent-emerald-500"
          />
          <p className="font-mono text-[10px] leading-none text-slate-500">
            {Math.round(potentiometerPosition * 100)} %
          </p>
        </div>
      )}

      {isBattery && renderValue('voltage', formatVoltage(voltage), 'Voltaje de la batería')}

      {isPowerSupply && (
        <>
          {renderValue('voltage', formatVoltage(voltage), 'Voltaje de la fuente')}
          {renderValue('current', formatCurrentLimit(maxCurrent), 'Corriente máxima de la fuente')}
        </>
      )}

      {isBuzzer && (
        <p
          className={`font-mono text-[10px] leading-none ${
            buzzerOn ? 'text-amber-300' : 'text-slate-500'
          }`}
        >
          {buzzerOn ? '♪ Zumbando' : 'En silencio'}
        </p>
      )}

      {isCapacitor &&
        renderValue(
          'capacitance',
          formatCapacitance(capacitance),
          'Capacitancia del capacitor',
        )}

      {isResistor && bands.length > 0 && (
        <div
          className="flex h-3 w-20 items-stretch overflow-hidden rounded-[3px] ring-1 ring-black/50"
          style={{ backgroundColor: '#d8c9a3' }}
          role="img"
          aria-label={`Bandas de color: ${bandLabel}`}
          title={`Bandas: ${bandLabel}`}
        >
          {bands.map((band, index) => (
            <span
              key={`${band.name}-${index}`}
              className="h-full shrink-0"
              style={{
                backgroundColor: band.color,
                width: index < 2 ? 5 : 7,
                marginLeft: index === 0 ? 6 : index === 2 ? 10 : index === 3 ? 'auto' : 2,
                marginRight: index === 3 ? 6 : undefined,
              }}
            />
          ))}
        </div>
      )}
    </div>

    {menu &&
      createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Acciones de ${definition.name}`}
          style={{
            left: Math.min(menu.x, window.innerWidth - 140),
            top: Math.min(menu.y, window.innerHeight - 52),
          }}
          className="fixed z-50 flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900/95 p-1 shadow-xl backdrop-blur"
        >
          <button
            type="button"
            role="menuitem"
            onClick={handleDelete}
            title="Eliminar"
            aria-label="Eliminar componente"
            className="grid size-8 place-items-center rounded-md text-slate-400 transition hover:bg-red-500/15 hover:text-red-300"
          >
            <Trash2 className="size-4" />
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handleCopy}
            title="Copiar"
            aria-label="Copiar componente"
            className="grid size-8 place-items-center rounded-md text-slate-400 transition hover:bg-emerald-500/15 hover:text-emerald-300"
          >
            <Copy className="size-4" />
          </button>
          {editableField && (
            <button
              type="button"
              role="menuitem"
              onClick={handleEdit}
              title="Editar valor"
              aria-label="Editar valor del componente"
              className="grid size-8 place-items-center rounded-md text-slate-400 transition hover:bg-emerald-500/15 hover:text-emerald-300"
            >
              <Pencil className="size-4" />
            </button>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

export const CircuitNodeComponent = memo(CircuitNodeView);

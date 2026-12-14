import type { CircuitNode, ComponentKind, LedColor } from '../types';

export type PinSide = 'left' | 'right' | 'top' | 'bottom';

export type VisualPinSide = 'left' | 'right' | 'top' | 'bottom';

export type PinId =
  | 'negative'
  | 'positive'
  | 'terminal1'
  | 'terminal2'
  | 'anode'
  | 'cathode'
  | 'base'
  | 'collector'
  | 'emitter'
  | 'surfaceLeft'
  | 'deepLeft'
  | 'surfaceRight'
  | 'deepRight'
  | 'wiper';

export interface PinDefinition {
  id: PinId;
  label: string;
  shortLabel: string;
  side: PinSide;
  /** Posición a lo largo del lado, de 0 (arriba/izquierda) a 1 (abajo/derecha). */
  offset?: number;
}

const CLOCKWISE_SIDES: VisualPinSide[] = ['top', 'right', 'bottom', 'left'];

/** Lado visual de un pin según el espejo horizontal y la rotación del componente. */
export function resolvePinSide(
  pin: PinDefinition,
  flipped: boolean,
  rotation: number,
): VisualPinSide {
  const mirrored: VisualPinSide = flipped
    ? pin.side === 'left'
      ? 'right'
      : pin.side === 'right'
        ? 'left'
        : pin.side
    : pin.side;
  const steps = ((Math.round(rotation / 90) % 4) + 4) % 4;
  return CLOCKWISE_SIDES[(CLOCKWISE_SIDES.indexOf(mirrored) + steps) % 4];
}

export interface ComponentDefinition {
  kind: ComponentKind;
  name: string;
  spec: string;
  pins: PinDefinition[];
  /** Tensión de la fuente, en voltios. */
  voltage?: number;
  /** Resistencia, en ohmios. */
  resistance?: number;
  /** Capacitancia, en faradios. */
  capacitance?: number;
  /** Caída de tensión directa, en voltios. */
  forwardVoltage?: number;
  /** Corriente directa máxima, en amperios. */
  maxCurrent?: number;
  /** Corriente mínima de funcionamiento (zumbador), en amperios. */
  minCurrent?: number;
  /** Potencia máxima que puede disipar, en vatios. */
  maxPower?: number;
}

export const DEFAULT_RESISTANCE = 1000;

export const DEFAULT_RESISTOR_POWER = 0.25;

/** Resistencia típica del agua entre dos cables sumergidos. */
export const DEFAULT_WATER_RESISTANCE = 10_000;

/** Nivel de agua inicial del vaso, en porcentaje. */
export const DEFAULT_WATER_LEVEL = 100;

/** Umbral de detección de nivel bajo, en porcentaje. */
export const DEFAULT_WATER_THRESHOLD = 50;

/** Resistencia total por defecto de un potenciómetro. */
export const DEFAULT_POTENTIOMETER_RESISTANCE = 10_000;

/** Posición inicial del cursor de un potenciómetro (0–1). */
export const DEFAULT_POTENTIOMETER_POSITION = 0.5;

/** Capacitancia por defecto de un capacitor, en faradios (100 µF). */
export const DEFAULT_CAPACITANCE = 100e-6;

/** Resistencia interna por defecto de un zumbador, en ohmios. */
export const DEFAULT_BUZZER_RESISTANCE = 1000;

export const DEFAULT_BATTERY_VOLTAGE = 9;

export const DEFAULT_SUPPLY_VOLTAGE = 12;

export const DEFAULT_SUPPLY_CURRENT = 1;

export interface LedColorDefinition {
  id: LedColor;
  name: string;
  /** Caída de tensión directa típica, en voltios. */
  forwardVoltage: number;
  color: string;
}

export const LED_COLORS: LedColorDefinition[] = [
  { id: 'red', name: 'Rojo', forwardVoltage: 2, color: '#ef4444' },
  { id: 'green', name: 'Verde', forwardVoltage: 2.1, color: '#22c55e' },
  { id: 'amber', name: 'Ámbar', forwardVoltage: 2, color: '#f59e0b' },
  { id: 'blue', name: 'Azul', forwardVoltage: 3, color: '#3b82f6' },
  { id: 'white', name: 'Blanco', forwardVoltage: 3.2, color: '#f8fafc' },
];

export const DEFAULT_LED_COLOR: LedColor = 'red';

export function findLedColor(color: LedColor | undefined): LedColorDefinition {
  return LED_COLORS.find((option) => option.id === color) ?? LED_COLORS[0];
}

export const COMPONENT_CATALOG: ComponentDefinition[] = [
  {
    kind: 'BATTERY',
    name: 'Batería',
    spec: 'Voltaje ajustable · terminales + y −',
    voltage: DEFAULT_BATTERY_VOLTAGE,
    pins: [
      { id: 'positive', label: 'Positivo', shortLabel: '+', side: 'left' },
      { id: 'negative', label: 'Negativo', shortLabel: '−', side: 'right' },
    ],
  },
  {
    kind: 'POWER_SUPPLY',
    name: 'Fuente de poder',
    spec: 'Voltaje y corriente ajustables · terminales + y −',
    voltage: DEFAULT_SUPPLY_VOLTAGE,
    maxCurrent: DEFAULT_SUPPLY_CURRENT,
    pins: [
      { id: 'positive', label: 'Positivo', shortLabel: '+', side: 'left' },
      { id: 'negative', label: 'Negativo', shortLabel: '−', side: 'right' },
    ],
  },
  {
    kind: 'RESISTOR',
    name: 'Resistencia',
    spec: 'Valor ajustable · terminales 1 y 2',
    resistance: DEFAULT_RESISTANCE,
    maxPower: DEFAULT_RESISTOR_POWER,
    pins: [
      { id: 'terminal1', label: 'Terminal 1', shortLabel: '1', side: 'left' },
      { id: 'terminal2', label: 'Terminal 2', shortLabel: '2', side: 'right' },
    ],
  },
  {
    kind: 'LED',
    name: 'LED',
    spec: 'Ánodo (A) → cátodo (K)',
    forwardVoltage: 2,
    maxCurrent: 0.02,
    pins: [
      { id: 'anode', label: 'Ánodo', shortLabel: 'A', side: 'left' },
      { id: 'cathode', label: 'Cátodo', shortLabel: 'K', side: 'right' },
    ],
  },
  {
    kind: 'NPN_TRANSISTOR',
    name: 'Transistor NPN',
    spec: 'Base (B) · Colector (C) · Emisor (E)',
    pins: [
      { id: 'base', label: 'Base', shortLabel: 'B', side: 'left' },
      { id: 'collector', label: 'Colector', shortLabel: 'C', side: 'top' },
      { id: 'emitter', label: 'Emisor', shortLabel: 'E', side: 'bottom' },
    ],
  },
  {
    kind: 'SWITCH',
    name: 'Interruptor',
    spec: 'Abre o cierra el circuito · terminales 1 y 2',
    pins: [
      { id: 'terminal1', label: 'Terminal 1', shortLabel: '1', side: 'left' },
      { id: 'terminal2', label: 'Terminal 2', shortLabel: '2', side: 'right' },
    ],
  },
  {
    kind: 'WATER_GLASS',
    name: 'Vaso de agua',
    spec: 'Sensor de nivel · electrodos a distintas profundidades',
    resistance: DEFAULT_WATER_RESISTANCE,
    pins: [
      { id: 'surfaceLeft', label: 'Superficie izquierda', shortLabel: 'Si', side: 'left', offset: 0.5 },
      { id: 'deepLeft', label: 'Fondo izquierdo', shortLabel: 'Fi', side: 'left', offset: 0.78 },
      { id: 'surfaceRight', label: 'Superficie derecha', shortLabel: 'Sd', side: 'right', offset: 0.5 },
      { id: 'deepRight', label: 'Fondo derecho', shortLabel: 'Fd', side: 'right', offset: 0.78 },
    ],
  },
  {
    kind: 'POTENTIOMETER',
    name: 'Potenciómetro',
    spec: 'Resistencia y cursor ajustables · 3 terminales',
    resistance: DEFAULT_POTENTIOMETER_RESISTANCE,
    pins: [
      { id: 'terminal1', label: 'Extremo 1', shortLabel: '1', side: 'left' },
      { id: 'wiper', label: 'Cursor', shortLabel: 'W', side: 'bottom' },
      { id: 'terminal2', label: 'Extremo 2', shortLabel: '2', side: 'right' },
    ],
  },
  {
    kind: 'CAPACITOR',
    name: 'Capacitor',
    spec: 'Capacitancia ajustable · terminales 1 y 2',
    capacitance: DEFAULT_CAPACITANCE,
    pins: [
      { id: 'terminal1', label: 'Terminal 1', shortLabel: '1', side: 'left' },
      { id: 'terminal2', label: 'Terminal 2', shortLabel: '2', side: 'right' },
    ],
  },
  {
    kind: 'BUZZER',
    name: 'Zumbador',
    spec: 'Zumbador piezo · resistencia interna ajustable',
    resistance: DEFAULT_BUZZER_RESISTANCE,
    minCurrent: 0.001,
    maxCurrent: 0.03,
    pins: [
      { id: 'terminal1', label: 'Terminal 1', shortLabel: '1', side: 'left' },
      { id: 'terminal2', label: 'Terminal 2', shortLabel: '2', side: 'right' },
    ],
  },
];

export const COMPONENT_BY_KIND = Object.fromEntries(
  COMPONENT_CATALOG.map((component) => [component.kind, component]),
) as Record<ComponentKind, ComponentDefinition>;

export const COMPONENT_MIME = 'application/electrosim-component';

export function isComponentKind(value: string): value is ComponentKind {
  return value in COMPONENT_BY_KIND;
}

export function findPin(node: { data: { kind: ComponentKind } }, pinId: string | null | undefined) {
  if (!pinId) return undefined;
  return COMPONENT_BY_KIND[node.data.kind].pins.find((pin) => pin.id === pinId);
}

/** Describe un terminal como "Componente · Pin", por ejemplo "Batería · Positivo". */
export function describePin(node: CircuitNode, pinId: string | null | undefined): string {
  const definition = COMPONENT_BY_KIND[node.data.kind];
  if (!pinId) return definition.name;

  const pin = definition.pins.find((candidate) => candidate.id === pinId);
  return pin ? `${definition.name} · ${pin.label}` : `${definition.name} · ${pinId}`;
}

function formatNumber(value: number) {
  return Number(value.toFixed(2)).toString().replace('.', ',');
}

/** Convierte ohmios a un texto legible, por ejemplo 1000 → "1 kΩ". */
export function formatResistance(ohms: number): string {
  if (ohms >= 1_000_000) return `${formatNumber(ohms / 1_000_000)} MΩ`;
  if (ohms >= 1000) return `${formatNumber(ohms / 1000)} kΩ`;
  return `${formatNumber(ohms)} Ω`;
}

/** Convierte voltios a un texto legible, por ejemplo 9 → "9 V". */
export function formatVoltage(volts: number): string {
  return `${formatNumber(volts)} V`;
}

/** Convierte faradios a un texto legible, por ejemplo 0,0001 → "100 µF". */
export function formatCapacitance(farads: number): string {
  if (farads >= 1) return `${formatNumber(farads)} F`;
  if (farads >= 1e-3) return `${formatNumber(farads * 1e3)} mF`;
  if (farads >= 1e-6) return `${formatNumber(farads * 1e6)} µF`;
  return `${formatNumber(farads * 1e9)} nF`;
}

/** Convierte amperios a un texto legible, por ejemplo 1 → "1 A" o 0,5 → "500 mA". */
export function formatCurrentLimit(amperes: number): string {
  if (amperes < 1) return `${formatNumber(amperes * 1000)} mA`;
  return `${formatNumber(amperes)} A`;
}

/** Convierte vatios a un texto legible, por ejemplo 0,25 → "250 mW". */
export function formatPower(watts: number): string {
  if (watts < 1) return `${formatNumber(watts * 1000)} mW`;
  return `${formatNumber(watts)} W`;
}

/**
 * Interpreta una corriente introducida por el usuario.
 * Admite "1", "0,5", "1.5A", "500mA" o "2 amperios".
 */
export function parseCurrent(text: string): number | null {
  const normalized = text.trim().toLowerCase().replace(/\s/g, '').replace(',', '.');

  let multiplier = 1;
  let numeric = normalized;

  if (normalized.endsWith('ma')) {
    multiplier = 0.001;
    numeric = normalized.slice(0, -2);
  } else {
    numeric = normalized.replace(/amperios?/g, '').replace(/amps?/g, '').replace(/a$/, '');
  }

  const value = Number(numeric);
  if (!Number.isFinite(value) || value <= 0) return null;

  return value * multiplier;
}

/** Interpreta un voltaje introducido por el usuario, como "9", "4,5" o "12V". */
export function parseVoltage(text: string): number | null {
  const normalized = text.trim().toLowerCase().replace(/\s/g, '').replace(',', '.');
  const cleaned = normalized.replace(/volts?/g, '').replace(/v/g, '');

  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;

  return value;
}

/**
 * Interpreta un valor introducido por el usuario.
 * Admite "1000", "1k", "1 kΩ", "4,7k", "220Ω" o "1M".
 */
export function parseResistance(text: string): number | null {
  const normalized = text.trim().toLowerCase().replace(/\s/g, '').replace(',', '.');
  const cleaned = normalized.replace(/ohms?/g, '').replace(/ω/g, '');

  let multiplier = 1;
  let numeric = cleaned;

  if (cleaned.endsWith('k')) {
    multiplier = 1000;
    numeric = cleaned.slice(0, -1);
  } else if (cleaned.endsWith('m')) {
    multiplier = 1_000_000;
    numeric = cleaned.slice(0, -1);
  }

  const value = Number(numeric);
  if (!Number.isFinite(value) || value <= 0) return null;

  return Math.round(value * multiplier);
}

/**
 * Interpreta una capacitancia introducida por el usuario.
 * Admite "100", "100uF", "0,1mF", "1F" o "10nF". Sin sufijo se asume µF.
 */
export function parseCapacitance(text: string): number | null {
  const normalized = text.trim().toLowerCase().replace(/\s/g, '').replace(',', '.');
  let numeric = normalized.replace(/faradios?/g, '');

  const units: Array<[string, number]> = [
    ['mf', 1e-3],
    ['uf', 1e-6],
    ['µf', 1e-6],
    ['nf', 1e-9],
    ['pf', 1e-12],
    ['f', 1],
  ];

  let multiplier = 1e-6;
  const unit = units.find(([suffix]) => numeric.endsWith(suffix));
  if (unit) {
    multiplier = unit[1];
    numeric = numeric.slice(0, -unit[0].length);
  }

  const value = Number(numeric);
  if (!Number.isFinite(value) || value <= 0) return null;

  return value * multiplier;
}

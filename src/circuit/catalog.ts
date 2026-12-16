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
  | 'wiper'
  | 'ground' | 'vcc' | 'trigger' | 'output' | 'reset' | 'control' | 'threshold' | 'discharge'
  | 'mt1' | 'mt2' | 'gate' | 'drain' | 'source' | 'ac1' | 'ac2'
  | 'inputPlus' | 'inputMinus' | 'coilPlus' | 'coilMinus' | 'common' | 'normallyOpen' | 'normallyClosed';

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
  /** Tensión de ruptura inversa, para el diodo Zener. */
  breakdownVoltage?: number;
  /** Corriente directa máxima, en amperios. */
  maxCurrent?: number;
  /** Corriente mínima de funcionamiento (zumbador), en amperios. */
  minCurrent?: number;
  /** Potencia máxima que puede disipar, en vatios. */
  maxPower?: number;
  frequency?: number;
  dutyCycle?: number;
  inductance?: number;
  breakover?: number;
  gain?: number;
  thresholdVoltage?: number;
  gateCurrent?: number;
  holdingCurrent?: number;
  ratedPower?: number;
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

const passivePins: PinDefinition[] = [
  { id: 'terminal1', label: 'Terminal 1', shortLabel: '1', side: 'left' },
  { id: 'terminal2', label: 'Terminal 2', shortLabel: '2', side: 'right' },
];
const diodePins: PinDefinition[] = [
  { id: 'anode', label: 'Ánodo', shortLabel: 'A', side: 'left' },
  { id: 'cathode', label: 'Cátodo', shortLabel: 'K', side: 'right' },
];

export const COMPONENT_CATALOG: ComponentDefinition[] = [
  { kind: 'GROUND', name: 'Tierra (GND)', spec: 'Referencia común de 0 V', pins: [
    { id: 'ground', label: 'Tierra', shortLabel: 'GND', side: 'top' },
  ] },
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

export const EXTRA_COMPONENTS: ComponentDefinition[] = [
  { kind: 'DIODE', name: 'Diodo de silicio', spec: 'Rectificador · Vf ≈ 0,7 V', forwardVoltage: 0.7, pins: diodePins },
  { kind: 'SCHOTTKY', name: 'Diodo Schottky', spec: 'Baja caída directa · Vf ≈ 0,3 V', forwardVoltage: 0.3, pins: diodePins },
  { kind: 'ZENER', name: 'Diodo Zener', spec: 'Vf ≈ 0,7 V · Vz ≈ 5,1 V', forwardVoltage: 0.7, breakdownVoltage: 5.1, pins: diodePins },
  { kind: 'LDR', name: 'Fotorresistencia (LDR)', spec: 'Resistencia equivalente según luz · ajustable', resistance: 10000, pins: passivePins },
  { kind: 'NTC', name: 'Termistor NTC', spec: 'Resistencia equivalente según temperatura · ajustable', resistance: 10000, pins: passivePins },
  { kind: 'PTC', name: 'Termistor PTC', spec: 'Resistencia equivalente según temperatura · ajustable', resistance: 1000, pins: passivePins },
  { kind: 'INDUCTOR', name: 'Inductor / bobina', spec: 'Inductancia y resistencia del devanado ajustables', inductance: 0.01, resistance: 10, pins: passivePins },
  { kind: 'ELECTROLYTIC_CAPACITOR', name: 'Capacitor electrolítico', spec: 'Polarizado · circuito abierto en DC estable', capacitance: DEFAULT_CAPACITANCE, pins: [
    { id: 'terminal1', label: 'Positivo', shortLabel: '+', side: 'left' },
    { id: 'terminal2', label: 'Negativo', shortLabel: '−', side: 'right' },
  ] },
];
const pin = (id: PinId, label: string, shortLabel: string, side: PinSide, offset?: number): PinDefinition =>
  ({ id, label, shortLabel, side, offset });
const bjtPins = [pin('base','Base','B','left'),pin('collector','Colector','C','top'),pin('emitter','Emisor','E','bottom')];
const mosPins = [pin('gate','Compuerta','G','left'),pin('drain','Drenador','D','top'),pin('source','Fuente','S','bottom')];
const voltagePins = [pin('positive','Salida positiva','+','left'),pin('negative','Retorno','−','right')];
export const TEMPORAL_COMPONENTS: ComponentDefinition[] = [
  { kind:'TIMER_555', name:'NE555 / LM555', spec:'Temporizador DIP-8 · astable y monoestable', pins:[
    pin('ground','1 · Tierra','1 GND','left',.14),
    pin('trigger','2 · Disparo','2 TRIG','left',.38),
    pin('output','3 · Salida','3 OUT','left',.62),
    pin('reset','4 · Reinicio','4 RST','left',.86),
    pin('vcc','8 · Alimentación','8 VCC','right',.14),
    pin('discharge','7 · Descarga','7 DIS','right',.38),
    pin('threshold','6 · Umbral','6 THR','right',.62),
    pin('control','5 · Control','5 CV','right',.86),
  ] },
  { kind:'AC_SOURCE', name:'Fuente AC', spec:'Onda senoidal · voltaje RMS y frecuencia', voltage:24, frequency:60, pins:voltagePins },
  { kind:'PULSE_SOURCE', name:'Generador de pulsos', spec:'Señal cuadrada · amplitud, Hz y ciclo útil', voltage:5, frequency:1, dutyCycle:50, pins:voltagePins },
  { kind:'DIAC', name:'DIAC DB3', spec:'Disparo bidireccional · ruptura ajustable', breakover:32, holdingCurrent:0.002, pins:passivePins },
  { kind:'TRIAC', name:'TRIAC', spec:'Conmutación AC · enclavamiento hasta cruce por cero', gateCurrent:0.005, holdingCurrent:0.005, pins:[pin('gate','Gate','G','left'),pin('mt2','Terminal principal 2','MT2','top'),pin('mt1','Terminal principal 1','MT1','bottom')] },
  { kind:'SCR', name:'SCR / Tiristor', spec:'Rectificador controlado · enclavamiento', gateCurrent:0.005, holdingCurrent:0.005, pins:[pin('gate','Compuerta','G','left'),pin('anode','Ánodo','A','top'),pin('cathode','Cátodo','K','bottom')] },
  { kind:'BC547', name:'BC547 · NPN', spec:'Transistor de señal · ganancia ajustable', gain:200, pins:bjtPins },
  { kind:'TIP41C', name:'TIP41C · NPN', spec:'Transistor de potencia · modelo educativo', gain:40, pins:bjtPins },
  { kind:'BC557', name:'BC557 · PNP', spec:'Transistor de señal PNP', gain:200, pins:bjtPins },
  { kind:'TIP42C', name:'TIP42C · PNP', spec:'Transistor de potencia PNP', gain:40, pins:bjtPins },
  { kind:'NMOS', name:'MOSFET canal N', spec:'Compuerta aislada · umbral ajustable', thresholdVoltage:2.5, resistance:0.1, pins:mosPins },
  { kind:'PMOS', name:'MOSFET canal P', spec:'Conmutador de lado alto · umbral ajustable', thresholdVoltage:2.5, resistance:0.1, pins:mosPins },
  { kind:'LAMP', name:'Bombilla / lámpara', spec:'Carga resistiva nominal · brillo proporcional a potencia', voltage:12, ratedPower:5, pins:passivePins },
  { kind:'LED_STRIP', name:'Módulo LED 12 V', spec:'Tira LED resistiva equivalente · color ajustable', voltage:12, resistance:100, pins:diodePins },
  { kind:'BRIDGE_RECTIFIER', name:'Puente rectificador', spec:'Cuatro diodos · rectificación de onda completa', pins:[pin('ac1','Entrada AC 1','~1','left',.3),pin('ac2','Entrada AC 2','~2','left',.7),pin('positive','Salida positiva','+','right',.3),pin('negative','Salida negativa','−','right',.7)] },
  { kind:'LM358', name:'LM358 (1 canal)', spec:'Amplificador operacional idealizado · alimentación simple o doble', gain:10000, pins:[pin('inputPlus','Entrada no inversora','IN+','left',.3),pin('inputMinus','Entrada inversora','IN−','left',.7),pin('vcc','Alimentación positiva','V+','top'),pin('ground','Alimentación negativa','V−','bottom'),pin('output','Salida','OUT','right')] },
  { kind:'RELAY', name:'Relé SPDT', spec:'Bobina DC · contactos COM, NO y NC', voltage:12, resistance:400, pins:[pin('coilPlus','Bobina positiva','C+','left',.3),pin('coilMinus','Bobina negativa','C−','left',.7),pin('common','Común','COM','right',.2),pin('normallyOpen','Normalmente abierto','NO','right',.5),pin('normallyClosed','Normalmente cerrado','NC','right',.8)] },
];
COMPONENT_CATALOG.push(...EXTRA_COMPONENTS, ...TEMPORAL_COMPONENTS);
export const TEMPORAL_KINDS = new Set(TEMPORAL_COMPONENTS.map(c=>c.kind));
export function modelCategory(kind: ComponentKind) {
  if (['BATTERY','POWER_SUPPLY','AC_SOURCE','PULSE_SOURCE','GROUND'].includes(kind)) return 'Fuentes';
  if (['RESISTOR','POTENTIOMETER','CAPACITOR','ELECTROLYTIC_CAPACITOR','INDUCTOR'].includes(kind)) return 'Pasivos';
  if (['LED','LED_STRIP','LAMP','BUZZER'].includes(kind)) return 'Salidas';
  if (['LDR','NTC','PTC','WATER_GLASS'].includes(kind)) return 'Sensores';
  if (['TIMER_555','LM358'].includes(kind)) return 'Integrados';
  if (['SWITCH','RELAY'].includes(kind)) return 'Mandos';
  return 'Semiconductores';
}

export function isDiodeKind(kind: ComponentKind) {
  return kind === 'LED' || kind === 'DIODE' || kind === 'SCHOTTKY' || kind === 'ZENER';
}
export function isExtraResistive(kind: ComponentKind | undefined) {
  return kind === 'LDR' || kind === 'NTC' || kind === 'PTC' || kind === 'INDUCTOR';
}
/** Modelos educativos: LDR logarítmica, NTC B=3950 K, PTC resistivo lineal. */
export function effectiveResistance(data: CircuitNode['data']): number {
  const base = data.resistance ?? COMPONENT_BY_KIND[data.kind].resistance ?? DEFAULT_RESISTANCE;
  if (data.kind === 'LDR') {
    const light = Math.max(0, Math.min(100, data.lightLevel ?? 50));
    return base * 10 ** (2 - light / 25);
  }
  const temp = Math.max(0, Math.min(100, data.temperature ?? 25));
  if (data.kind === 'NTC') return base * Math.exp(3950 * (1 / (temp + 273.15) - 1 / 298.15));
  if (data.kind === 'PTC') return base * (1 + 0.00385 * (temp - 25));
  return base;
}
export function isCapacitorKind(kind: ComponentKind | undefined) {
  return kind === 'CAPACITOR' || kind === 'ELECTROLYTIC_CAPACITOR';
}

export const COMPONENT_BY_KIND = Object.fromEntries(
  COMPONENT_CATALOG.map((component) => [component.kind, component]),
) as Record<ComponentKind, ComponentDefinition>;

export const COMPONENT_MIME = 'application/electrosim-component';

export function isComponentKind(value: string): value is ComponentKind {
  return Object.hasOwn(COMPONENT_BY_KIND, value);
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

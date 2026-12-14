export interface ResistorBand {
  name: string;
  color: string;
}

export interface ResistorTolerance {
  value: number;
  label: string;
  bandName: string;
  color: string;
}

export const DEFAULT_TOLERANCE = 5;

export const RESISTOR_TOLERANCES: ResistorTolerance[] = [
  { value: 1, label: '±1 %', bandName: 'marrón', color: '#92400e' },
  { value: 2, label: '±2 %', bandName: 'rojo', color: '#ef4444' },
  { value: 5, label: '±5 %', bandName: 'dorado', color: '#d4af37' },
  { value: 10, label: '±10 %', bandName: 'plateado', color: '#cbd5e1' },
];

const DIGIT_BANDS: ResistorBand[] = [
  { name: 'negro', color: '#1f2937' },
  { name: 'marrón', color: '#92400e' },
  { name: 'rojo', color: '#ef4444' },
  { name: 'naranja', color: '#f97316' },
  { name: 'amarillo', color: '#facc15' },
  { name: 'verde', color: '#22c55e' },
  { name: 'azul', color: '#3b82f6' },
  { name: 'violeta', color: '#8b5cf6' },
  { name: 'gris', color: '#94a3b8' },
  { name: 'blanco', color: '#f8fafc' },
];

function multiplierBand(exponent: number): ResistorBand {
  if (exponent === -1) return { name: 'dorado', color: '#d4af37' };
  if (exponent === -2) return { name: 'plateado', color: '#cbd5e1' };
  if (exponent >= 0 && exponent <= 9) return DIGIT_BANDS[exponent];
  return { name: 'gris', color: '#94a3b8' };
}

function digitBand(value: number): ResistorBand {
  return DIGIT_BANDS[Math.min(9, Math.max(0, value))];
}

export function findTolerance(value: number | undefined): ResistorTolerance {
  return (
    RESISTOR_TOLERANCES.find((option) => option.value === value) ??
    RESISTOR_TOLERANCES.find((option) => option.value === DEFAULT_TOLERANCE)!
  );
}

/**
 * Devuelve las cuatro bandas de un resistor (dos cifras, multiplicador y tolerancia)
 * redondeando el valor a dos cifras significativas.
 */
export function getResistorBands(
  resistance: number,
  tolerance: number = DEFAULT_TOLERANCE,
): ResistorBand[] {
  if (!Number.isFinite(resistance) || resistance <= 0) return [];

  let exponent = Math.floor(Math.log10(resistance)) - 1;
  let mantissa = Math.round(resistance / 10 ** exponent);

  if (mantissa >= 100) {
    exponent += 1;
    mantissa = Math.round(mantissa / 10);
  }

  const first = Math.floor(mantissa / 10);
  const second = mantissa % 10;

  return [
    digitBand(first),
    digitBand(second),
    multiplierBand(exponent),
    { name: findTolerance(tolerance).bandName, color: findTolerance(tolerance).color },
  ];
}

export type WireColor = 'slate' | 'red' | 'amber' | 'green' | 'blue' | 'violet';

export interface WireColorDefinition {
  id: WireColor;
  name: string;
  color: string;
}

export const WIRE_COLORS: WireColorDefinition[] = [
  { id: 'slate', name: 'Gris', color: '#64748b' },
  { id: 'red', name: 'Rojo', color: '#ef4444' },
  { id: 'amber', name: 'Ámbar', color: '#f59e0b' },
  { id: 'green', name: 'Verde', color: '#22c55e' },
  { id: 'blue', name: 'Azul', color: '#3b82f6' },
  { id: 'violet', name: 'Violeta', color: '#8b5cf6' },
];

export const DEFAULT_WIRE_COLOR: WireColor = 'slate';

export function findWireColor(value: unknown): WireColorDefinition {
  return WIRE_COLORS.find((option) => option.id === value) ?? WIRE_COLORS[0];
}

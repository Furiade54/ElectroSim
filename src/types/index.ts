import type { Node } from '@xyflow/react';

export type SimulationStatus = 'idle' | 'running' | 'stopped';

export type ConsoleLevel = 'info' | 'success' | 'warning' | 'error';

export interface ConsoleMessage {
  id: number;
  level: ConsoleLevel;
  message: string;
  timestamp: Date;
}

export type ComponentKind =
  | 'BATTERY_9V'
  | 'POWER_SUPPLY'
  | 'RESISTOR_1K'
  | 'LED'
  | 'NPN_TRANSISTOR'
  | 'SWITCH'
  | 'WATER_GLASS'
  | 'POTENTIOMETER'
  | 'CAPACITOR'
  | 'BUZZER';

export type LedColor = 'red' | 'green' | 'amber' | 'blue' | 'white';

export interface CircuitNodeData extends Record<string, unknown> {
  kind: ComponentKind;
  /** Valor de la resistencia en ohmios. Se usa en RESISTOR_1K, WATER_GLASS, POTENTIOMETER y BUZZER. */
  resistance?: number;
  /** Posición del cursor del potenciómetro, de 0 a 1. Solo se usa en POTENTIOMETER. */
  position?: number;
  /** Capacitancia en faradios. Solo se usa en CAPACITOR. */
  capacitance?: number;
  /** Tolerancia de la resistencia en porcentaje. Solo se usa en RESISTOR_1K. */
  tolerance?: number;
  /** Tensión de la fuente en voltios. Se usa en BATTERY_9V y POWER_SUPPLY. */
  voltage?: number;
  /** Límite de corriente de la fuente de poder, en amperios. Solo se usa en POWER_SUPPLY. */
  maxCurrent?: number;
  /** Color del LED. Solo se usa en LED. */
  ledColor?: LedColor;
  /** Estado del interruptor: cerrado conduce, abierto no. Solo se usa en SWITCH. */
  closed?: boolean;
  /** Espejo horizontal: intercambia los pines izquierda/derecha. */
  flipped?: boolean;
  /** Rotación visual en grados (múltiplos de 90). */
  rotation?: number;
}

export type CircuitNode = Node<CircuitNodeData, 'circuit'>;

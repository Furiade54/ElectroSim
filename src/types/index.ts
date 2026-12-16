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
  | 'BATTERY'
  | 'POWER_SUPPLY'
  | 'RESISTOR'
  | 'LED'
  | 'NPN_TRANSISTOR'
  | 'SWITCH'
  | 'WATER_GLASS'
  | 'POTENTIOMETER'
  | 'CAPACITOR'
  | 'BUZZER'
  | 'GROUND'
  | 'DIODE'
  | 'SCHOTTKY'
  | 'ZENER'
  | 'LDR'
  | 'NTC'
  | 'PTC'
  | 'INDUCTOR'
  | 'ELECTROLYTIC_CAPACITOR'
  | 'TIMER_555'
  | 'AC_SOURCE'
  | 'PULSE_SOURCE'
  | 'DIAC'
  | 'TRIAC'
  | 'SCR'
  | 'BC547'
  | 'TIP41C'
  | 'BC557'
  | 'TIP42C'
  | 'NMOS'
  | 'PMOS'
  | 'LAMP'
  | 'LED_STRIP'
  | 'BRIDGE_RECTIFIER'
  | 'LM358'
  | 'RELAY';

export type LedColor = 'red' | 'green' | 'amber' | 'blue' | 'white';

export interface CircuitNodeData extends Record<string, unknown> {
  kind: ComponentKind;
  /** Valor de la resistencia en ohmios. Se usa en RESISTOR, WATER_GLASS, POTENTIOMETER y BUZZER. */
  resistance?: number;
  /** Luz relativa en %, para la LDR. */
  lightLevel?: number;
  /** Temperatura en °C para NTC/PTC. */
  temperature?: number;
  /** Posición del cursor del potenciómetro, de 0 a 1. Solo se usa en POTENTIOMETER. */
  position?: number;
  /** Capacitancia en faradios. Solo se usa en CAPACITOR. */
  capacitance?: number;
  /** Tolerancia de la resistencia en porcentaje. Solo se usa en RESISTOR. */
  tolerance?: number;
  /** Tensión de la fuente en voltios. Se usa en BATTERY y POWER_SUPPLY. */
  voltage?: number;
  /** Parámetros del modelo temporal; unidades SI salvo indicación. */
  frequency?: number;
  dutyCycle?: number;
  inductance?: number;
  breakover?: number;
  gain?: number;
  thresholdVoltage?: number;
  gateCurrent?: number;
  holdingCurrent?: number;
  ratedPower?: number;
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
  /** Nivel de agua del vaso, de 0 a 100 (%). Solo se usa en WATER_GLASS. */
  nivelAgua?: number;
  /** Umbral de detección de nivel bajo, de 0 a 100 (%). Solo se usa en WATER_GLASS. */
  umbralAlarma?: number;
}

export type CircuitNode = Node<CircuitNodeData, 'circuit'>;

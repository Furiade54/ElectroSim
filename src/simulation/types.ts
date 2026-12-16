import type { Edge } from '@xyflow/react';
import type { CircuitNode } from '../types';

export interface CircuitSnapshot {
  nodes: CircuitNode[];
  edges: Edge[];
}

export type DiagnosticLevel = 'info' | 'success' | 'warning' | 'error';

export interface SimulationDiagnostic {
  level: DiagnosticLevel;
  message: string;
}

/** Sentido de la corriente en cada cable respecto a su origen y destino. */
export type EdgeFlow = Record<string, 'forward' | 'reverse'>;

/** Corrección sugerida por el simulador para resolver un problema detectado. */
export interface SimulationFix {
  kind: 'invert-led';
  nodeId: string;
  label: string;
}

export type ActuatorKind = 'LED' | 'BUZZER' | 'LED_STRIP' | 'LAMP';

/** Estado eléctrico individual de un actuador, extensible a nuevos tipos. */
export interface ActuatorState {
  kind: ActuatorKind;
  nodeId: string;
  on: boolean;
  current: number | null;
  voltage: number | null;
  diagnostics: SimulationDiagnostic[];
}

export interface SimulationOutcome {
  ledOn: boolean;
  buzzerOn: boolean;
  /** El circuito sigue en simulación aunque no circule corriente (p. ej., interruptor abierto). */
  active: boolean;
  current: number | null;
  flow: EdgeFlow;
  /** Estados por actuador (clave = id del componente). */
  actuators?: Record<string, ActuatorState>;
  temporal?: import('./transient/engine').TemporalOutcome['temporal'];
  measurements?: Record<string, { voltage: number | null; current: number | null; power: number | null }>;
  /** Corrección sugerida para aplicar con un clic, si el problema tiene arreglo directo. */
  fix?: SimulationFix;
}

export interface SimulationResult extends SimulationOutcome {
  diagnostics: SimulationDiagnostic[];
}

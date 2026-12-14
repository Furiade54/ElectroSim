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

export interface SimulationOutcome {
  ledOn: boolean;
  buzzerOn: boolean;
  /** El circuito sigue en simulación aunque no circule corriente (p. ej., interruptor abierto). */
  active: boolean;
  current: number | null;
  flow: EdgeFlow;
}

export interface SimulationResult extends SimulationOutcome {
  diagnostics: SimulationDiagnostic[];
}

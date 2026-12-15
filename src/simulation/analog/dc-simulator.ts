/**
 * Punto de entrada clásico del simulador DC.
 *
 * El análisis está separado en tres niveles:
 * 1. `circuit/model/electrical-nodes.ts` — construcción de la topología eléctrica.
 * 2. `circuit/validation/topology.ts` — validación estructural y detección de errores.
 * 3. `simulation/analog/electrical-analysis.ts` — comportamiento y condiciones
 *    eléctricas (polarización, conducción, tensiones, corrientes y estados).
 *
 * Este archivo conserva la API histórica `simulateCircuit` para el editor y las
 * pruebas; toda la lógica vive en el nivel 3.
 */
import { simulateElectricalCircuit } from './electrical-analysis';
import type { CircuitSnapshot, SimulationResult } from '../types';

export function simulateCircuit(snapshot: CircuitSnapshot): SimulationResult {
  return simulateElectricalCircuit(snapshot);
}

export { analyzeElectricalCircuit, formatCurrent } from './electrical-analysis';
export type {
  ComponentElectricalAnalysis,
  ComponentElectricalState,
  ElectricalAnalysis,
} from './electrical-analysis';

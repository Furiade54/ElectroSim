import type { Edge } from '@xyflow/react';
import {
  DEFAULT_WATER_LEVEL,
  DEFAULT_WATER_THRESHOLD,
  isComponentKind,
} from '../circuit/catalog';
import { clampWaterPercent } from '../circuit/water-sensor';
import type { CircuitNode, ComponentKind } from '../types';

const DB_NAME = 'electrosim';
const DB_VERSION = 1;
const STORE_NAME = 'simulations';

/** Contenido serializable de una simulación. */
export interface SimulationSnapshot {
  projectName: string;
  nodes: CircuitNode[];
  edges: Edge[];
}

/** Datos visibles de una simulación guardada (sin el JSON completo). */
export interface SimulationSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  components: number;
  cables: number;
}

export interface SavedSimulation extends SimulationSummary, SimulationSnapshot {}

interface SimulationRecord extends SimulationSummary {
  json: string;
}

let fallbackId = 0;

function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  fallbackId += 1;
  return `simulation-${Date.now().toString(36)}-${fallbackId}`;
}

/** Serializa el circuito como un objeto JSON. */
export function serializeSimulation(snapshot: SimulationSnapshot): string {
  return JSON.stringify(snapshot);
}

/** Codifica el circuito en base64url para incluirlo en un enlace compartido. */
export function encodeProjectForUrl(snapshot: SimulationSnapshot): string {
  const json = serializeSimulation(snapshot);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Recupera el circuito codificado en un enlace compartido, o null si no es válido. */
export function decodeProjectFromUrl(encoded: string): SimulationSnapshot | null {
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return parseSimulation(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

const LEGACY_NODE_KINDS: Record<string, ComponentKind> = {
  BATTERY_9V: 'BATTERY',
  RESISTOR_1K: 'RESISTOR',
};

/** Migra tipos antiguos guardados en proyectos previos al renombrado. */
function normalizeLegacyNode(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const node = value as { data?: unknown };
  if (!node.data || typeof node.data !== 'object') return value;
  const data = node.data as { kind?: unknown };
  const mapped = typeof data.kind === 'string' ? LEGACY_NODE_KINDS[data.kind] : undefined;
  if (!mapped) return value;
  return { ...node, data: { ...data, kind: mapped } };
}

/** Completa los valores por defecto de sensores guardados en versiones anteriores. */
function normalizeWaterNode(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  const node = value as { data?: unknown };
  if (!node.data || typeof node.data !== 'object') return value;
  const data = node.data as { kind?: unknown; nivelAgua?: unknown; umbralAlarma?: unknown };
  if (data.kind !== 'WATER_GLASS') return value;

  const nivelAgua =
    typeof data.nivelAgua === 'number' && Number.isFinite(data.nivelAgua)
      ? clampWaterPercent(data.nivelAgua)
      : DEFAULT_WATER_LEVEL;
  const umbralAlarma =
    typeof data.umbralAlarma === 'number' && Number.isFinite(data.umbralAlarma)
      ? clampWaterPercent(data.umbralAlarma)
      : DEFAULT_WATER_THRESHOLD;

  return { ...node, data: { ...data, nivelAgua, umbralAlarma } };
}

function isValidNode(value: unknown): value is CircuitNode {
  if (!value || typeof value !== 'object') return false;
  const node = value as Partial<CircuitNode>;
  if (typeof node.id !== 'string' || node.id.length === 0) return false;
  if (node.type !== undefined && node.type !== 'circuit') return false;
  if (
    !node.position ||
    typeof node.position.x !== 'number' ||
    typeof node.position.y !== 'number' ||
    !Number.isFinite(node.position.x) ||
    !Number.isFinite(node.position.y)
  ) {
    return false;
  }
  if (!node.data || typeof node.data !== 'object') return false;
  const kind = (node.data as { kind?: unknown }).kind;
  return typeof kind === 'string' && isComponentKind(kind);
}

function isValidEdge(value: unknown): value is Edge {
  if (!value || typeof value !== 'object') return false;
  const edge = value as Partial<Edge>;
  return (
    typeof edge.id === 'string' &&
    edge.id.length > 0 &&
    typeof edge.source === 'string' &&
    typeof edge.target === 'string'
  );
}

/** Recupera el circuito desde el JSON guardado, o null si no es válido. */
export function parseSimulation(json: string): SimulationSnapshot | null {
  try {
    const parsed = JSON.parse(json) as Partial<SimulationSnapshot> | null;
    if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) return null;

    const nodes = parsed.nodes.map((node) => normalizeWaterNode(normalizeLegacyNode(node)));
    const edges = parsed.edges;
    if (!nodes.every(isValidNode) || !edges.every(isValidEdge)) return null;

    const validNodes = nodes as CircuitNode[];
    const validEdges = edges as Edge[];
    const nodeIds = new Set(validNodes.map((node) => node.id));
    if (nodeIds.size !== validNodes.length) return null;
    if (
      !validEdges.every((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
    ) {
      return null;
    }

    return {
      projectName: typeof parsed.projectName === 'string' ? parsed.projectName : 'Circuito',
      nodes: validNodes,
      edges: validEdges,
    };
  } catch {
    return null;
  }
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB no está disponible en este navegador.'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir IndexedDB.'));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Error de IndexedDB.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Error de IndexedDB.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Transacción cancelada.'));
  });
}

function toSummary(record: SimulationRecord): SimulationSummary {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    components: record.components,
    cables: record.cables,
  };
}

/** Guarda el circuito actual como un objeto JSON en IndexedDB. */
export async function saveSimulation(
  name: string,
  snapshot: SimulationSnapshot,
): Promise<SimulationSummary> {
  const database = await openDatabase();
  const now = new Date().toISOString();
  const record: SimulationRecord = {
    id: createId(),
    name,
    createdAt: now,
    updatedAt: now,
    components: snapshot.nodes.length,
    cables: snapshot.edges.length,
    json: serializeSimulation(snapshot),
  };

  const transaction = database.transaction(STORE_NAME, 'readwrite');
  transaction.objectStore(STORE_NAME).put(record);
  await transactionDone(transaction);
  database.close();

  return toSummary(record);
}

/** Lista las simulaciones guardadas, de la más reciente a la más antigua. */
export async function listSimulations(): Promise<SimulationSummary[]> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const records = (await requestToPromise(
    transaction.objectStore(STORE_NAME).getAll(),
  )) as SimulationRecord[];
  database.close();

  return records
    .map(toSummary)
    .sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
}

/** Carga una simulación guardada y la deserializa desde su JSON. */
export async function loadSimulation(id: string): Promise<SavedSimulation | null> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readonly');
  const record = (await requestToPromise(
    transaction.objectStore(STORE_NAME).get(id),
  )) as SimulationRecord | undefined;
  database.close();

  if (!record) return null;
  const snapshot = parseSimulation(record.json);
  if (!snapshot) return null;

  return { ...toSummary(record), ...snapshot };
}

/** Elimina una simulación guardada. */
export async function deleteSimulation(id: string): Promise<void> {
  const database = await openDatabase();
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  transaction.objectStore(STORE_NAME).delete(id);
  await transactionDone(transaction);
  database.close();
}

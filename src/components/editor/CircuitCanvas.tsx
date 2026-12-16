import { ExampleProjects } from './ExampleProjects';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  NodeChangeset,
  Panel,
  ReactFlow,
  useNodesStore,
  useReactFlow,
} from '@xyflow/react';
import { ArrowLeftRight, MousePointerClick, Trash2, TriangleAlert } from 'lucide-react';
import { COMPONENT_MIME, isComponentKind } from '../../circuit/catalog';
import {
  buildWireGeometries,
  computeWireDecorations,
  EMPTY_WIRE_DECORATIONS,
} from '../../circuit/wire-routing';
import { buildElectricalNodes } from '../../circuit/model/electrical-nodes';
import { formatCurrent } from '../../simulation/analog/dc-simulator';
import { useEditorStore } from '../../store/editor-store';
import type { CircuitNode } from '../../types';
import { WireDecorationsContext, WireEdge } from '../edges/WireEdge';
import { CircuitNodeComponent } from './CircuitNode';

const nodeTypes = { circuit: CircuitNodeComponent };
const edgeTypes = { smoothstep: WireEdge };

function CanvasContent() {
  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);
  const onNodesChange = useEditorStore((state) => state.onNodesChange);
  const onEdgesChange = useEditorStore((state) => state.onEdgesChange);
  const onConnect = useEditorStore((state) => state.onConnect);
  const addComponent = useEditorStore((state) => state.addComponent);
  const copySelectedNodes = useEditorStore((state) => state.copySelectedNodes);
  const pasteNodes = useEditorStore((state) => state.pasteNodes);
  const simulationMode = useEditorStore(state=>state.simulationMode);
  const setSimulationMode = useEditorStore(state=>state.setSimulationMode);
  const simulation = useEditorStore((state) => state.simulation);
  const draggingComponent = useEditorStore((state) => state.draggingComponent);
  const pendingDrop = useEditorStore((state) => state.pendingDrop);
  const clearPendingDrop = useEditorStore((state) => state.clearPendingDrop);
  const clearCircuit = useEditorStore((state) => state.clearCircuit);
  const applySimulationFix = useEditorStore((state) => state.applySimulationFix);
  const { screenToFlowPosition } = useReactFlow();
  const nodeLookup = useNodesStore((state) => state.nodeLookup);
  const [isDragOver, setIsDragOver] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [isCanvasReady, setIsCanvasReady] = useState(false);
  const trashRef = useRef<HTMLDivElement>(null);
  const [draggedNode, setDraggedNode] = useState<string | null>(null);
  const [overTrash, setOverTrash] = useState(false);
  const selectedNodes = nodes.filter(node => node.selected);
  const selectedCount = selectedNodes.length + edges.filter(edge => edge.selected).length;
  const { deleteElements } = useReactFlow();
  const trashHit = (event: MouseEvent | TouchEvent) => {
    const point = 'changedTouches' in event ? event.changedTouches[0] ?? event.touches[0] : event;
    const rect = trashRef.current?.getBoundingClientRect();
    return Boolean(point && rect && point.clientX >= rect.left && point.clientX <= rect.right &&
      point.clientY >= rect.top && point.clientY <= rect.bottom);
  };
  const onNodeDragStart = useCallback((_event: MouseEvent | TouchEvent, node: CircuitNode) => {
    setDraggedNode(node.id);
    setOverTrash(false);
  }, []);
  const onNodeDrag = useCallback((event: MouseEvent | TouchEvent) => {
    setOverTrash(trashHit(event));
  }, []);
  const onNodeDragStop = useCallback((event: MouseEvent | TouchEvent, node: CircuitNode) => {
    const cancelled = event.type === 'touchcancel' || event.type === 'pointercancel';
    if (!cancelled && trashHit(event)) onNodesChange(new NodeChangeset([{ id: node.id, type: 'remove' }]));
    setDraggedNode(null);
    setOverTrash(false);
  }, [onNodesChange]);
  useEffect(() => {
    const cancelDrag = () => { setDraggedNode(null); setOverTrash(false); };
    window.addEventListener('touchcancel', cancelDrag);
    window.addEventListener('blur', cancelDrag);
    return () => {
      window.removeEventListener('touchcancel', cancelDrag);
      window.removeEventListener('blur', cancelDrag);
    };
  }, []);

  /**
   * React Flow necesita que su contenedor tenga ancho y alto. Esperamos a que
   * el layout esté medido para evitar el aviso de contenedor vacío (#004).
   */
  useEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;

    const measure = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setIsCanvasReady(true);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Coloca el componente soltado desde la biblioteca usando el propio lienzo.
  useEffect(() => {
    if (!pendingDrop) return;
    try {
      const point = screenToFlowPosition({ x: pendingDrop.screenX, y: pendingDrop.screenY });
      addComponent(pendingDrop.kind, { x: point.x - 64, y: point.y - 32 });
    } catch {
      addComponent(pendingDrop.kind, { x: 120, y: 120 });
    } finally {
      clearPendingDrop();
    }
  }, [pendingDrop, screenToFlowPosition, addComponent, clearPendingDrop]);

  // Copiar y pegar componentes seleccionados con Ctrl/Cmd + C y Ctrl/Cmd + V.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key.toLowerCase() === 'c') {
        if (copySelectedNodes()) event.preventDefault();
      } else if (event.key.toLowerCase() === 'v') {
        event.preventDefault();
        pasteNodes();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [copySelectedNodes, pasteNodes]);

  const displayEdges = useMemo(() => {
    const flow = simulation?.flow;
    if (!flow || Object.keys(flow).length === 0) return edges;

    return edges.map((edge) => {
      const direction = flow[edge.id];
      if (!direction) return edge;

      return {
        ...edge,
        className:
          direction === 'reverse'
            ? 'current-flow current-flow-reverse'
            : 'current-flow',
      };
    });
  }, [edges, simulation]);

  /**
   * Cruces de cables: se calculan a partir de la geometría real de los cables
   * y de los nodos eléctricos existentes. Solo afecta a la representación.
   */
  const wireDecorations = useMemo(() => {
    if (edges.length === 0) return EMPTY_WIRE_DECORATIONS;
    const rootOfPin = buildElectricalNodes(edges, nodes);
    const geometries = buildWireGeometries(edges, nodeLookup, rootOfPin);
    return computeWireDecorations(geometries);
  }, [edges, nodes, nodeLookup]);

  const onDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes(COMPONENT_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setIsDragOver(true);
  }, []);

  const onDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDragOver(false);

      const kind = event.dataTransfer.getData(COMPONENT_MIME);
      if (!isComponentKind(kind)) return;

      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      addComponent(kind, { x: point.x - 64, y: point.y - 32 });
    },
    [addComponent, screenToFlowPosition],
  );

  return (
    <div
      ref={wrapperRef}
      data-canvas-drop="true"
      className={`electro-canvas absolute inset-0 ${
        isDragOver || draggingComponent ? 'ring-2 ring-inset ring-emerald-500/40' : ''
      }`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {draggingComponent && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center">
          <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300 backdrop-blur">
            Suelta en el lienzo para añadir
          </span>
        </div>
      )}
      {isCanvasReady && (
        <WireDecorationsContext.Provider value={wireDecorations}>
          <ReactFlow
            nodes={nodes}
            edges={displayEdges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeDragStart={onNodeDragStart}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            nodeDragThreshold={5}
            zoomOnPinch
            zoomOnDoubleClick={false}
            connectOnClick
            connectionRadius={20}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            connectionMode={ConnectionMode.Loose}
            connectionLineStyle={{ stroke: '#34d399', strokeWidth: 2 }}
            fitView
            fitViewOptions={{ padding: "12%", maxZoom: 1.25 }}
            minZoom={0.2}
            maxZoom={3}
            snapToGrid
            snapGrid={[10, 10]}
            deleteKeyCode={['Backspace', 'Delete']}
            className="bg-slate-950"
          >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="#1e293b" />
          <Controls showInteractive={false} fitViewOptions={{ padding: "12%", maxZoom: 1.5 }} />
          <Panel position="top-left">
            <div className="flex items-center gap-2">
              <div className="hidden rounded-md border border-slate-800 bg-slate-950/80 px-2.5 py-1 text-[11px] text-slate-500 backdrop-blur sm:block">
                Lienzo de trabajo · {nodes.length} {nodes.length === 1 ? 'componente' : 'componentes'}{' '}
                · {edges.length} {edges.length === 1 ? 'cable' : 'cables'}
              </div>
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                disabled={nodes.length === 0 && edges.length === 0}
                title="Limpiar lienzo"
                aria-label="Limpiar lienzo"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-950/80 px-2 py-1 text-[11px] font-medium text-slate-400 backdrop-blur transition hover:border-red-500/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="size-3.5" />
                <span className="hidden sm:inline">Limpiar</span>
              </button>
              <button type="button" aria-label="Modo de simulación" title="Auto conserva DC clásico; Tiempo activa transitorios incluso sin circuitos integrados"
                onClick={()=>setSimulationMode(simulationMode==='auto'?'temporal':'auto')}
                className="rounded-md border border-emerald-500/30 bg-slate-950/90 px-2 py-1 text-[10px] font-semibold text-emerald-300">
                {simulationMode==='auto'?'AUTO':'TIEMPO'}
              </button>
              <ExampleProjects/>
            </div>
          </Panel>
          {selectedCount > 0 && !draggedNode && (
            <Panel position="bottom-center">
              <button type="button" aria-label="Eliminar selección" title="Eliminar selección"
                className="flex min-h-11 items-center gap-2 rounded-lg border border-red-400/35 bg-slate-900/95 px-3 text-xs font-medium text-red-300 shadow-lg hover:bg-red-950"
                onClick={() => void deleteElements({nodes: selectedNodes, edges: edges.filter(edge => edge.selected)})}>
                <Trash2 className="size-4" /> Eliminar
              </button>
            </Panel>
          )}
          {simulation?.temporal && <Panel position="top-right">
            <div className="rounded-md border border-emerald-500/40 bg-slate-950/90 px-2 py-1 text-[10px] font-mono text-emerald-300">
              t = {simulation.temporal.time.toFixed(2)} s
            </div>
          </Panel>}
          {!simulation?.temporal && simulation?.current !== null &&
            (simulation?.ledOn || simulation?.buzzerOn) && (
              <Panel position="top-right">
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300 backdrop-blur">
                  {simulation.ledOn && 'LED encendido'}
                  {simulation.ledOn && simulation.buzzerOn && ' · '}
                  {simulation.buzzerOn && 'Zumbador activo'}
                  {' · I = '}
                  {formatCurrent(simulation.current)}
                </div>
              </Panel>
            )}
          </ReactFlow>
        </WireDecorationsContext.Provider>
      )}

      {/* Screen-space target, independent of canvas zoom and node positions. Always
          mounted so bounds remain available during the final touch event. */}
      <div ref={trashRef} aria-hidden={!draggedNode}
        className={`pointer-events-none absolute bottom-3 right-3 z-30 flex min-h-20 w-28 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-2 text-center text-xs font-semibold shadow-xl transition-colors ${draggedNode ? 'opacity-100' : 'opacity-0'} ${overTrash ? 'border-red-300 bg-red-600 text-white' : 'border-red-400/65 bg-slate-900/95 text-red-300'}`}>
        <Trash2 className="size-6" />
        {overTrash ? 'Suelta para eliminar' : 'Arrastra aquí'}
      </div>

      {simulation?.fix && !draggedNode && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-3">
          <div className="pointer-events-auto flex max-w-md flex-wrap items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-950/90 px-3 py-2 text-[11px] text-red-200 shadow-lg backdrop-blur">
            <TriangleAlert className="size-3.5 shrink-0 text-red-300" />
            <span className="text-center">
              Polaridad invertida: intercambia los cables del LED (ánodo al positivo, cátodo al
              negativo).
            </span>
            <button
              type="button"
              onClick={applySimulationFix}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-400/40 bg-red-400/10 px-2 py-1 font-semibold text-red-100 transition hover:bg-red-400/20"
            >
              <ArrowLeftRight className="size-3.5" />
              {simulation.fix.label}
            </button>
          </div>
        </div>
      )}

      {nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex max-w-xs flex-col items-center gap-3 text-center">
            <div className="grid size-11 place-items-center rounded-full border border-slate-800 bg-slate-900/80 text-slate-600">
              <MousePointerClick className="size-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-slate-400">Lienzo vacío</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Arrastra componentes desde la biblioteca o tócalos para añadirlos y construir el
                circuito.
              </p>
            </div>
          </div>
        </div>
      )}

      {confirmClear && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar limpieza del lienzo"
          onClick={() => setConfirmClear(false)}
        >
          <div
            className="w-full max-w-xs rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-md bg-red-500/10 text-red-300 ring-1 ring-red-500/30">
                <Trash2 className="size-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-200">¿Limpiar el lienzo?</h2>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  Se eliminarán {nodes.length} {nodes.length === 1 ? 'componente' : 'componentes'} y{' '}
                  {edges.length} {edges.length === 1 ? 'cable' : 'cables'}. El nombre del proyecto
                  se conserva.
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  clearCircuit();
                  setConfirmClear(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-medium text-red-300 transition hover:border-red-500/50 hover:bg-red-500/20"
              >
                <Trash2 className="size-3.5" />
                Limpiar lienzo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function CircuitCanvas() {
  return <CanvasContent />;
}

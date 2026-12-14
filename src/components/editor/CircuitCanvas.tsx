import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  Panel,
  ReactFlow,
  useReactFlow,
} from '@xyflow/react';
import { MousePointerClick } from 'lucide-react';
import { COMPONENT_MIME, isComponentKind } from '../../circuit/catalog';
import { formatCurrent } from '../../simulation/analog/dc-simulator';
import { useEditorStore } from '../../store/editor-store';
import { CircuitNodeComponent } from './CircuitNode';

const nodeTypes = { circuit: CircuitNodeComponent };

function CanvasContent() {
  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);
  const onNodesChange = useEditorStore((state) => state.onNodesChange);
  const onEdgesChange = useEditorStore((state) => state.onEdgesChange);
  const onConnect = useEditorStore((state) => state.onConnect);
  const addComponent = useEditorStore((state) => state.addComponent);
  const simulation = useEditorStore((state) => state.simulation);
  const draggingComponent = useEditorStore((state) => state.draggingComponent);
  const pendingDrop = useEditorStore((state) => state.pendingDrop);
  const clearPendingDrop = useEditorStore((state) => state.clearPendingDrop);
  const { screenToFlowPosition } = useReactFlow();
  const [isDragOver, setIsDragOver] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [isCanvasReady, setIsCanvasReady] = useState(false);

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
      className={`absolute inset-0 ${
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
        <ReactFlow
          nodes={nodes}
          edges={displayEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          nodeTypes={nodeTypes}
          connectionMode={ConnectionMode.Loose}
          connectionLineStyle={{ stroke: '#34d399', strokeWidth: 2 }}
          fitView
          fitViewOptions={{ padding: 0.4 }}
          minZoom={0.5}
          maxZoom={2}
          snapToGrid
          snapGrid={[10, 10]}
          deleteKeyCode={['Backspace', 'Delete']}
          className="bg-slate-950"
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="#1e293b" />
          <Controls showInteractive={false} />
          <Panel position="top-left">
            <div className="hidden rounded-md border border-slate-800 bg-slate-950/80 px-2.5 py-1 text-[11px] text-slate-500 backdrop-blur sm:block">
              Lienzo de trabajo · {nodes.length} {nodes.length === 1 ? 'componente' : 'componentes'}{' '}
              · {edges.length} {edges.length === 1 ? 'cable' : 'cables'}
            </div>
          </Panel>
          {simulation?.current !== null &&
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
    </div>
  );
}

export function CircuitCanvas() {
  return <CanvasContent />;
}

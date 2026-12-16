import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Braces, Library, MousePointer2, SlidersHorizontal, Terminal, X } from 'lucide-react';
import { ReactFlowProvider } from '@xyflow/react';
import { ComponentLibrary } from '../components/library/ComponentLibrary';
import { CircuitCanvas } from '../components/editor/CircuitCanvas';
import { JsonProjectEditor } from '../components/json/JsonProjectEditor';
import { PropertiesPanel } from '../components/properties/PropertiesPanel';
import { BottomPanel } from './layout/BottomPanel';
import { TopBar } from './layout/TopBar';
import { decodeProjectFromUrl } from '../storage/simulation-db';
import { useEditorStore } from '../store/editor-store';

type MobilePanel = 'properties' | 'console' | 'json';

const MOBILE_PANEL_TITLES: Record<MobilePanel, string> = {
  properties: 'Propiedades',
  console: 'Consola y conexiones',
  json: 'Editor JSON',
};

const MOBILE_QUERY = '(max-width: 767px), (pointer: coarse)';
const WIDE_QUERY = '(min-width: 1280px)';

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia(query);
    const handleChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(mediaQuery.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [query]);

  return matches;
}

function useIsMobile() {
  return useMediaQuery(MOBILE_QUERY);
}

function MobileTab({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex h-14 flex-col items-center justify-center gap-1 text-[10px] font-medium transition ${
        active ? 'text-emerald-300' : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {children}
      {label}
    </button>
  );
}

export function App() {
  return (
    <ReactFlowProvider>
      <AppLayout />
    </ReactFlowProvider>
  );
}

function AppLayout() {
  const isMobile = useIsMobile();
  const isWide = useMediaQuery(WIDE_QUERY);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(true);
  const importProject = useEditorStore((state) => state.importProject);

  // Carga un circuito recibido mediante un enlace compartido (#circuit=...).
  useEffect(() => {
    const prefix = '#circuit=';
    if (!window.location.hash.startsWith(prefix)) return;

    const snapshot = decodeProjectFromUrl(window.location.hash.slice(prefix.length));
    if (!snapshot) return;

    importProject(snapshot);
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.search}`,
    );
  }, [importProject]);

  if (isMobile) {
    return (
      <div className="electro-app flex h-full min-w-0 flex-col overflow-hidden bg-slate-950 text-slate-100">
        <TopBar />
        <div className="flex min-h-0 flex-1">
          {libraryOpen && <ComponentLibrary compact onInteract={() => setMobilePanel(null)} />}
          <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-slate-950">
            <CircuitCanvas />

            {mobilePanel && (
              <div className="absolute inset-0 z-20 flex flex-col bg-slate-900">
                <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-800 px-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    {MOBILE_PANEL_TITLES[mobilePanel]}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobilePanel(null)}
                    aria-label="Cerrar panel"
                    className="grid size-8 place-items-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                <div className="electro-mobile-panel min-h-0 flex-1 overflow-hidden">
                  {mobilePanel === 'properties' && <PropertiesPanel />}
                  {mobilePanel === 'console' && <BottomPanel showJsonTab={false} />}
                  {mobilePanel === 'json' && <JsonProjectEditor />}
                </div>
              </div>
            )}
          </main>
        </div>

        <nav
          aria-label="Paneles"
          className="grid shrink-0 grid-cols-5 border-t border-slate-800 bg-slate-900/70 pb-[env(safe-area-inset-bottom)]"
        >
          <MobileTab active={libraryOpen} label="Piezas" onClick={() => {
            setLibraryOpen(open => !open);
            setMobilePanel(null);
          }}>
            <Library className="size-5" />
          </MobileTab>
          <MobileTab
            active={mobilePanel === null}
            label="Lienzo"
            onClick={() => setMobilePanel(null)}
          >
            <MousePointer2 className="size-5" />
          </MobileTab>
          <MobileTab
            active={mobilePanel === 'properties'}
            label="Propiedades"
            onClick={() => setMobilePanel('properties')}
          >
            <SlidersHorizontal className="size-5" />
          </MobileTab>
          <MobileTab
            active={mobilePanel === 'console'}
            label="Consola"
            onClick={() => setMobilePanel('console')}
          >
            <Terminal className="size-5" />
          </MobileTab>
          <MobileTab
            active={mobilePanel === 'json'}
            label="JSON"
            onClick={() => setMobilePanel('json')}
          >
            <Braces className="size-5" />
          </MobileTab>
        </nav>
      </div>
    );
  }

  return (
    <div className="electro-app flex h-full min-w-0 flex-col overflow-hidden bg-slate-950 text-slate-100">
      <TopBar
        jsonOpen={jsonOpen}
        onToggleJson={isWide ? () => setJsonOpen((open) => !open) : undefined}
      />
      <div className="flex min-h-0 flex-1">
        <ComponentLibrary />
        <main className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-slate-950">
          <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
            <CircuitCanvas />
          </div>
          {jsonOpen && isWide && (
            <aside className="flex w-80 shrink-0 flex-col border-l border-slate-800 bg-slate-900/40 2xl:w-[28rem]">
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-800 px-3">
                <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Braces className="size-3.5 text-emerald-400" />
                  Editor JSON
                </span>
                <button
                  type="button"
                  onClick={() => setJsonOpen(false)}
                  aria-label="Cerrar editor JSON"
                  title="Cerrar editor JSON"
                  className="grid size-7 place-items-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <div className="min-h-0 flex-1">
                <JsonProjectEditor />
              </div>
            </aside>
          )}
        </main>
        <PropertiesPanel />
      </div>
      <BottomPanel showJsonTab={!isWide} />
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Check, Copy, Download, Share2, Upload, X } from 'lucide-react';
import { encodeProjectForUrl, parseSimulation } from '../../storage/simulation-db';
import { useEditorStore } from '../../store/editor-store';

interface ShareProjectDialogProps {
  open: boolean;
  onClose: () => void;
}

function slugify(name: string) {
  const slug = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'circuito';
}

export function ShareProjectDialog({ open, onClose }: ShareProjectDialogProps) {
  const projectName = useEditorStore((state) => state.projectName);
  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);
  const importProject = useEditorStore((state) => state.importProject);

  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const shareUrl = useMemo(() => {
    if (!open) return '';
    const url = new URL(window.location.href);
    url.hash = `circuit=${encodeProjectForUrl({ projectName, nodes, edges })}`;
    return url.toString();
  }, [open, projectName, nodes, edges]);

  useEffect(() => {
    if (!open) return;
    setStatus(null);
    setCopied(false);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const copyLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = shareUrl;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (!ok) throw new Error('No se pudo copiar');
      }
      setCopied(true);
      setStatus({ tone: 'ok', text: 'Enlace copiado al portapapeles.' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatus({
        tone: 'error',
        text: 'No se pudo copiar. Selecciona el enlace y cópialo manualmente.',
      });
    }
  };

  const nativeShare = async () => {
    try {
      await navigator.share({ title: projectName, url: shareUrl });
      setStatus({ tone: 'ok', text: 'Enlace compartido.' });
    } catch {
      // El usuario canceló el diálogo del sistema.
    }
  };

  const exportJson = () => {
    try {
      const json = JSON.stringify({ projectName, nodes, edges }, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${slugify(projectName)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
      setStatus({ tone: 'ok', text: `Archivo exportado: ${slugify(projectName)}.json.` });
    } catch {
      setStatus({ tone: 'error', text: 'No se pudo exportar el archivo JSON.' });
    }
  };

  const importJson = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const snapshot = parseSimulation(await file.text());
      if (!snapshot) {
        setStatus({ tone: 'error', text: 'El archivo no contiene un circuito válido.' });
        return;
      }
      importProject(snapshot);
      onClose();
    } catch {
      setStatus({ tone: 'error', text: 'No se pudo leer el archivo JSON.' });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Compartir proyecto"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-slate-200">
            <Share2 className="size-4 text-emerald-400" />
            <h2 className="text-sm font-semibold">Compartir proyecto</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="grid size-7 place-items-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <section className="space-y-2">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Compartir enlace
            </h3>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Quien abra el enlace cargará este circuito en su navegador. El circuito va codificado
              dentro del propio enlace, sin servidor.
            </p>
            <input
              readOnly
              value={shareUrl}
              onFocus={(event) => event.currentTarget.select()}
              aria-label="Enlace para compartir"
              className="w-full rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 font-mono text-[10px] text-slate-400 outline-none transition focus:border-emerald-500/50"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void copyLink()}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-950 transition hover:bg-emerald-400"
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copied ? 'Copiado' : 'Copiar enlace'}
              </button>
              {canNativeShare && (
                <button
                  type="button"
                  onClick={() => void nativeShare()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
                >
                  <Share2 className="size-3.5" />
                  Compartir…
                </button>
              )}
            </div>
          </section>

          <section className="space-y-2 border-t border-slate-800 pt-4">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Exportar JSON
            </h3>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Descarga el circuito como archivo .json para enviarlo por cualquier medio o guardar
              una copia.
            </p>
            <button
              type="button"
              onClick={exportJson}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
            >
              <Download className="size-3.5" />
              Exportar JSON
            </button>
          </section>

          <section className="space-y-2 border-t border-slate-800 pt-4">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Importar JSON
            </h3>
            <p className="text-[11px] leading-relaxed text-slate-500">
              Carga un archivo .json exportado desde ElectroSim. Reemplazará el circuito actual.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => void importJson(event)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
            >
              <Upload className="size-3.5" />
              Importar JSON
            </button>
          </section>

          {status && (
            <p
              className={`rounded-md border px-2.5 py-2 text-[11px] ${
                status.tone === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              {status.text}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

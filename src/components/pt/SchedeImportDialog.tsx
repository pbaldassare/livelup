import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { readWorkbook, validateWorkbook, type ImportError, type ImportPlan } from '@/lib/import/schedeImport';
import { executeImportPlan, loadImportContext } from '@/lib/import/schedeImportSave';
import { cn } from '@/lib/utils';

const TRACCIATO_URL = '/tracciato-import-schede-livelapp.xlsx';
const ESEMPIO_URL = '/esempio-import-schede-livelapp.xlsx';
const MAX_SIZE_BYTES = 10 * 1024 * 1024;

type State =
  | { step: 'idle' }
  | { step: 'checking'; fileName: string }
  | { step: 'errors'; fileName: string; errors: ImportError[] }
  | { step: 'ready'; fileName: string; plan: ImportPlan }
  | { step: 'saving'; fileName: string; plan: ImportPlan; progress: string };

/** Caricamento massivo di schede (e programmi/assegnazioni) dal tracciato Excel ufficiale. */
export function SchedeImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>({ step: 'idle' });
  const busy = state.step === 'checking' || state.step === 'saving';

  const close = (next: boolean) => {
    if (busy) return;
    if (!next) setState({ step: 'idle' });
    onOpenChange(next);
  };

  const check = async (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = '';
    if (!file || !user?.id) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) return toast.error('Carica il tracciato in formato Excel (.xlsx)');
    if (file.size > MAX_SIZE_BYTES) return toast.error('File troppo grande (max 10 MB)');
    setState({ step: 'checking', fileName: file.name });
    try {
      const [wb, ctx] = await Promise.all([file.arrayBuffer().then(readWorkbook), loadImportContext(user.id)]);
      const { errors, plan } = validateWorkbook(wb, ctx);
      setState(errors.length ? { step: 'errors', fileName: file.name, errors } : { step: 'ready', fileName: file.name, plan });
    } catch (e) {
      console.error('Import schede: lettura fallita', e);
      toast.error(e instanceof Error ? e.message : 'File non leggibile');
      setState({ step: 'idle' });
    }
  };

  const save = async () => {
    if (state.step !== 'ready' || !user?.id) return;
    const { plan, fileName } = state;
    setState({ step: 'saving', fileName, plan, progress: 'Avvio…' });
    try {
      const res = await executeImportPlan(plan, user.id, (progress) => setState({ step: 'saving', fileName, plan, progress }));
      await Promise.all(
        ['pt-templates', 'pt-programs', 'pt-workouts', 'pt-athlete-workouts'].map((k) => queryClient.invalidateQueries({ queryKey: [k] })),
      );
      toast.success(
        `Importate ${res.templates} schede` +
          (res.programs ? `, ${res.programs} programmi` : '') +
          (res.workouts + res.programAssignments ? `, ${res.workouts + res.programAssignments} assegnazioni` : ''),
      );
      setState({ step: 'idle' });
      onOpenChange(false);
    } catch (e) {
      console.error('Import schede: salvataggio fallito', e);
      toast.error('Import non riuscito, nessuna scheda è stata salvata', {
        description: e instanceof Error ? e.message : undefined,
      });
      setState({ step: 'ready', fileName, plan });
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-2xl w-[calc(100%-2rem)] sm:w-full max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importa schede da Excel</DialogTitle>
          <DialogDescription>
            Compila il tracciato e caricalo: controlliamo tutto prima di salvare. Se c'è anche un solo errore non viene caricato nulla.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { href: TRACCIATO_URL, title: 'Tracciato vuoto', sub: 'Da compilare: una riga per esercizio' },
              { href: ESEMPIO_URL, title: 'Esempio compilato', sub: 'Tutti i protocolli, da usare come riferimento' },
            ].map((l) => (
              <a
                key={l.href}
                href={l.href}
                download
                className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm hover:bg-muted transition-colors"
              >
                <Download className="h-4 w-4 text-primary shrink-0" />
                <span className="flex-1">
                  <span className="font-medium text-foreground">{l.title}</span>
                  <span className="block text-xs text-muted-foreground">{l.sub}</span>
                </span>
              </a>
            ))}
          </div>

          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => check(e.target.files?.[0])}
            disabled={busy}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!busy) check(e.dataTransfer.files?.[0]);
            }}
            disabled={busy}
            className={cn(
              'w-full rounded-xl border-2 border-dashed p-6 flex flex-col items-center gap-2 text-center transition-colors',
              'border-primary/30 bg-primary/5 hover:bg-primary/10 hover:border-primary/50',
              busy && 'opacity-50 cursor-not-allowed',
            )}
          >
            {state.step === 'checking' ? (
              <Loader2 className="h-6 w-6 text-primary animate-spin" aria-hidden />
            ) : (
              <Upload className="h-6 w-6 text-primary" aria-hidden />
            )}
            <span className="font-medium text-foreground">
              {state.step === 'idle' ? 'Trascina qui il tracciato compilato o clicca per sceglierlo' : state.fileName}
            </span>
            <span className="text-xs text-muted-foreground">
              {state.step === 'checking' ? 'Controllo in corso…' : state.step === 'idle' ? 'Excel (.xlsx), max 10 MB' : 'Clicca per caricare un altro file'}
            </span>
          </button>

          {state.step === 'errors' && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 space-y-2" role="alert">
              <p className="flex items-center gap-2 text-sm font-medium text-destructive">
                <AlertTriangle className="h-4 w-4" />
                {state.errors.length === 1 ? '1 errore da correggere' : `${state.errors.length} errori da correggere`}
              </p>
              <div className="max-h-72 overflow-y-auto rounded border border-border bg-background">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted text-left">
                    <tr>
                      <th className="p-2 font-medium">Foglio</th>
                      <th className="p-2 font-medium">Riga</th>
                      <th className="p-2 font-medium">Campo</th>
                      <th className="p-2 font-medium">Problema</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.errors.map((e, i) => (
                      <tr key={i} className="border-t border-border align-top">
                        <td className="p-2 whitespace-nowrap">{e.sheet}</td>
                        <td className="p-2">{e.row ?? '—'}</td>
                        <td className="p-2 font-mono">{e.field ?? '—'}</td>
                        <td className="p-2">{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(state.step === 'ready' || state.step === 'saving') && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2 text-sm">
              <p className="flex items-center gap-2 font-medium text-foreground">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                File corretto, pronto da importare
              </p>
              <ul className="text-muted-foreground space-y-1">
                <li className="flex items-start gap-2">
                  <FileSpreadsheet className="h-4 w-4 mt-0.5 shrink-0" />
                  <span>
                    {state.plan.templates.length} schede:{' '}
                    {state.plan.templates.map((t) => t.title).join(', ')}
                  </span>
                </li>
                {state.plan.programs.length > 0 && <li>{state.plan.programs.length} programmi: {state.plan.programs.map((p) => p.name).join(', ')}</li>}
                {state.plan.assignments.length > 0 && (
                  <li>
                    {state.plan.assignments.length} assegnazioni a {new Set(state.plan.assignments.map((a) => a.email)).size} atleti (gli atleti
                    ricevono una notifica)
                  </li>
                )}
              </ul>
              {state.step === 'saving' && (
                <p className="flex items-center gap-2 text-foreground" aria-live="polite">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {state.progress}
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={busy}>
            Annulla
          </Button>
          <Button onClick={save} disabled={state.step !== 'ready'}>
            {state.step === 'saving' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
            Importa
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

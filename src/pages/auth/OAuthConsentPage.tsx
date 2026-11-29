import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { OAuthAuthorizationDetails } from '@supabase/supabase-js';
import { Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { oauthConsentPath } from '@/lib/oauthConsent';
import { Button } from '@/components/ui/button';
import { Logo } from '@/components/common/Logo';

/**
 * Consenso OAuth 2.1 per client esterni (es. assistenti IA collegati al server MCP).
 * Supabase Auth reindirizza qui con ?authorization_id=…; approva/nega e torna al client.
 */
export function OAuthConsentPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const authorizationId = searchParams.get('authorization_id');
  const { user, isAuthenticated, isLoading: authLoading, isRoleLoading, role } = useAuth();

  const [details, setDetails] = useState<OAuthAuthorizationDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The PT's own switch (Impostazioni → Visibilità): decides whether the assistant may also write.
  const [canWrite, setCanWrite] = useState(false);

  useEffect(() => {
    if (!authorizationId) {
      setError('Richiesta di autorizzazione non valida.');
      return;
    }
    if (authLoading) return;
    if (!isAuthenticated) {
      const next = oauthConsentPath(authorizationId);
      navigate(`/auth?${new URLSearchParams({ next })}`, { replace: true });
      return;
    }
    let cancelled = false;
    supabase.auth.oauth.getAuthorizationDetails(authorizationId).then(({ data, error: err }) => {
      if (cancelled) return;
      if (err || !data) {
        setError(err?.message || 'Richiesta di autorizzazione non trovata o scaduta.');
        return;
      }
      // Already consented earlier: Supabase gives the redirect straight away.
      if (data.redirect_url) {
        window.location.href = data.redirect_url;
        return;
      }
      setDetails(data);
    });
    return () => {
      cancelled = true;
    };
  }, [authorizationId, authLoading, isAuthenticated, navigate]);

  useEffect(() => {
    if (!user?.id || role !== 'pt') return;
    supabase
      .from('pt_profiles')
      .select('mcp_write_enabled')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => setCanWrite(!!data?.mcp_write_enabled));
  }, [user?.id, role]);

  const decide = async (approve: boolean) => {
    if (!authorizationId) return;
    setBusy(true);
    const { data, error: err } = approve
      ? await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
    if (err || !data) {
      setBusy(false);
      setError(err?.message || 'Operazione non riuscita, riprova.');
      return;
    }
    window.location.href = data.redirect_url;
  };

  if (error) {
    return (
      <div className="min-h-screen bg-background p-8 text-center space-y-4">
        <p className="text-muted-foreground">{error}</p>
        <Button variant="outline" onClick={() => navigate('/')}>
          Home
        </Button>
      </div>
    );
  }

  if (!details || isRoleLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Caricamento" />
      </div>
    );
  }

  const clientName = details.client.name || 'Applicazione esterna';
  const isPt = role === 'pt';

  return (
    <div className="min-h-screen bg-background p-4 flex items-center justify-center">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="flex justify-center">
          <Logo variant="icon" className="w-16 h-16" />
        </div>
        <div className="space-y-2 text-center">
          <h1 className="text-xl font-bold text-foreground">Autorizzi {clientName}?</h1>
          <p className="text-sm text-muted-foreground">
            Accesso richiesto per <span className="font-medium text-foreground">{details.user.email}</span>
          </p>
        </div>

        {isPt ? (
          <div className="rounded-lg bg-muted p-4 text-sm space-y-2">
            <p className="flex items-center gap-2 font-medium text-foreground">
              <ShieldCheck className="h-4 w-4 text-primary" />
              {clientName} potrà leggere:
            </p>
            <ul className="list-disc pl-5 text-muted-foreground space-y-1">
              <li>i tuoi atleti attivi, i loro profili e le tue note</li>
              <li>allenamenti assegnati, serie registrate e progressi</li>
              <li>la tua agenda e le statistiche</li>
              <li>il tuo archivio esercizi, le schede e i programmi</li>
              <li>le chat con gli atleti, coupon, pacchetti, pagamenti, nutrizione e corsi</li>
            </ul>
            <p className="font-medium text-foreground">
              {canWrite
                ? 'Potrà anche lavorare al posto tuo (schede, allenamenti, atleti, messaggi, eventi, coupon, pacchetti, nutrizione, corsi): lo hai attivato in Impostazioni → Visibilità.'
                : "Sola lettura: non potrà modificare nulla. Per permettere le modifiche attiva l'opzione in Impostazioni → Visibilità."}
            </p>
            <p className="text-muted-foreground">
              I dati dei tuoi atleti verranno inviati a questo servizio. Puoi revocare l'accesso quando vuoi.
            </p>
          </div>
        ) : (
          <p className="rounded-lg bg-muted p-4 text-sm text-muted-foreground">
            Il collegamento con gli assistenti IA è disponibile solo per gli account Personal Trainer.
          </p>
        )}

        {details.client.uri && (
          <p className="text-xs text-muted-foreground text-center break-all">{details.client.uri}</p>
        )}

        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" disabled={busy} onClick={() => decide(false)}>
            Rifiuta
          </Button>
          {isPt && (
            <Button className="flex-1" disabled={busy} onClick={() => decide(true)}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Autorizza'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

# Livelapp MCP — collegare un assistente IA (Personal Trainer)

Il server MCP di Livelapp permette a un Personal Trainer di chiedere a un assistente IA (Claude, ChatGPT, Gemini, Copilot, Cursor…) informazioni sui propri atleti e sul proprio catalogo (esercizi, schede, programmi). Di base è in **sola lettura**; se il PT lo attiva, l'IA può anche creare e modificare esercizi, schede e programmi. Non può mai assegnare allenamenti né contattare gli atleti.

## In breve

| Cosa | Valore |
|---|---|
| URL del server MCP (uguale per tutte le IA) | `https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp` |
| Sito Livelapp (login e autorizzazione) | https://livelup.pages.dev |
| Pagina di autorizzazione | https://livelup.pages.dev/oauth/consent (si apre da sola durante il collegamento) |
| Chi può usarlo | Solo account **Personal Trainer** |
| Cosa vede l'IA | Esattamente ciò che il PT vede nell'app: i suoi atleti attivi (titolare o collaboratore) |

## Cosa serve

- Un account **PT** attivo su Livelapp.
- Un assistente IA che supporta i **connettori MCP personalizzati**: Claude (piani a pagamento), ChatGPT (modalità sviluppatore, piani a pagamento), Claude Code, Cursor, VS Code con Copilot, Gemini CLI.

## Come funziona il collegamento

1. Aggiungi il connettore nell'IA con l'URL del server.
2. L'IA apre il browser sulla pagina di accesso di Livelapp (https://livelup.pages.dev): accedi con email e password del tuo account PT.
3. Compare la pagina **"Autorizzi …?"** con l'elenco di cosa potrà leggere l'IA: premi **Autorizza**.
4. Torni all'IA, già collegata. Il collegamento resta attivo finché non lo rimuovi.

## Istruzioni per ogni assistente

Le voci di menu delle app cambiano spesso: se non le trovi, cerca "connettore personalizzato", "connector" o "MCP".

### Claude (claude.ai, app desktop e mobile)
1. **Impostazioni → Connettori → Aggiungi connettore personalizzato** (https://claude.ai/settings/connectors).
2. Nome `Livelapp`, URL `https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp` → **Aggiungi**.
3. Premi **Connetti** → accedi con l'account PT → **Autorizza**.
4. In una chat, attiva Livelapp dal menu strumenti e fai la tua domanda.

### ChatGPT
1. **Impostazioni → App e connettori → Avanzate** → attiva la **modalità sviluppatore**.
2. **Crea** un connettore: nome `Livelapp`, URL del server, autenticazione **OAuth**.
3. Accedi con l'account PT → **Autorizza**.
4. In chat, abilita il connettore dal menu **+**.

### Claude Code
```bash
claude mcp add --transport http livelapp https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp
```
Poi in Claude Code digita `/mcp`, scegli `livelapp` → **Authenticate**.

### Cursor — file `~/.cursor/mcp.json`
```json
{ "mcpServers": { "livelapp": { "url": "https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp" } } }
```

### VS Code (GitHub Copilot) — file `.vscode/mcp.json`
```json
{ "servers": { "livelapp": { "type": "http", "url": "https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp" } } }
```

### Gemini CLI — file `~/.gemini/settings.json`
```json
{ "mcpServers": { "livelapp": { "httpUrl": "https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp" } } }
```
Poi `/mcp auth livelapp`.

## Cosa può fare l'IA

| Strumento | Cosa restituisce |
|---|---|
| `elenca_atleti` | Atleti attivi con nome, email e relazione (titolare o collaboratore) |
| `scheda_atleta` | Profilo, obiettivi, livello, infortuni, note di salute e le tue note |
| `allenamenti_atleta` | Allenamenti assegnati, filtrabili per stato (attivo, completato, scaduto) e date |
| `dettaglio_allenamento` | Blocchi, esercizi prescritti e serie registrate (ripetizioni, peso, RPE) |
| `progressi_atleta` | Misurazioni nel tempo: peso, % grasso, circonferenze, sonno, energia, umore, stress |
| `agenda` | Appuntamenti ed eventi (senza date: prossimi 14 giorni) |
| `statistiche_pt` | Atleti attivi, allenamenti totali e completati, richieste, messaggi non letti, eventi |
| `cerca_esercizi` | Esercizi dell'archivio (pubblici, propri, cataloghi condivisi), per nome o categoria |
| `elenca_schede` | Le schede del PT con livello, ruolo e numero di esercizi |
| `dettaglio_scheda` | Una scheda con blocchi ed esercizi prescritti |
| `elenca_programmi` | I programmi del PT con le schede che li compongono |

### Modifiche (solo se il PT le attiva)

In Livelapp: **Impostazioni → Visibilità → "Assistenti IA: permetti modifiche"**, poi **Salva**. Spento (default) gli strumenti qui sotto rispondono "Scrittura non attiva". Si può spegnere in qualsiasi momento: vale subito, senza ricollegare l'IA.

| Strumento | Cosa fa |
|---|---|
| `crea_esercizio` | Crea un esercizio privato (nome, categoria, gruppi muscolari, livello, descrizione, link video) |
| `modifica_esercizio` | Modifica un esercizio creato dal PT |
| `elimina_esercizio` | Elimina un esercizio creato dal PT, solo se non è usato in schede, corsi o allenamenti assegnati |
| `crea_scheda` | Crea una scheda con esercizi a serie standard (serie, ripetizioni o secondi, carico, recupero, cadenza, note) |
| `modifica_scheda` | Cambia i dati di una scheda o ne sostituisce l'elenco esercizi |
| `crea_programma` | Crea un programma di più settimane, ricorrente o giorno per giorno |

Limiti voluti:
- Nessuno strumento tocca gli atleti: niente assegnazioni, notifiche o email.
- Niente protocolli avanzati (EMOM, AMRAP, superset…): si impostano dall'app. Una scheda che li contiene non può avere l'elenco esercizi sostituito dall'IA.
- Niente doppioni: stesso nome di un esercizio, scheda o programma già del PT → l'IA riceve l'ID di quello esistente.
- Gli esercizi creati dall'IA restano privati. Video solo come link `https://`.
- Ogni modifica è registrata in `audit_logs` (azione `mcp.<strumento>`, con il `client_id` dell'assistente).

### Domande di esempio
- "Elenca i miei atleti."
- "Come sta andando Marco nelle ultime 4 settimane?"
- "Quali atleti non completano un allenamento da più di 10 giorni?"
- "Confronta il peso di Giulia di settembre e di novembre."
- "Cosa ho in agenda giovedì?"
- "Riassumi l'ultimo allenamento di Luca: carichi e RPE."
- "Che schede ho per le gambe?"
- Con le modifiche attive: "Crea una scheda Core da 5 esercizi, 3 serie da 30 secondi, recupero 45 secondi."
- Con le modifiche attive: "Crea un programma di 4 settimane, lunedì-mercoledì-venerdì, che alterna le schede Spinta e Tirata."

## Revocare l'accesso
- Dal lato del PT: rimuovi il connettore Livelapp dall'IA.
- Dal lato admin: Supabase → Authentication → OAuth Server (https://supabase.com/dashboard/project/kxgaqnksylntokyrpaxp/auth/oauth-server) mostra i client registrati e permette di eliminarli.

## Problemi frequenti

| Problema | Causa e soluzione |
|---|---|
| "Il server MCP di Livelapp è riservato ai Personal Trainer" | L'account usato non è PT: esci e accedi con l'account PT. |
| Dopo il login non compare "Autorizza" | La richiesta è scaduta (10 minuti): rimuovi e ricollega il connettore. |
| L'IA risponde "Atleta non trovato tra i tuoi atleti attivi" | L'atleta non è collegato a te (o la connessione è terminata). Chiedi prima "elenca i miei atleti". |
| L'IA non vede il connettore | Verifica il piano dell'IA (i connettori personalizzati richiedono piani a pagamento) e che il connettore sia attivo nella chat. |
| "Token non valido o scaduto" | Ricollega il connettore: l'IA ripeterà il login. |
| "Scrittura non attiva" | Attiva "Assistenti IA: permetti modifiche" in Impostazioni → Visibilità e premi Salva. |
| "Hai già … con questo nome" | Esiste già: usa quello indicato o scegli un altro nome. |

## Privacy
I dati letti dall'IA (compresi infortuni e note di salute degli atleti) vengono inviati al fornitore dell'assistente scelto dal PT (Anthropic, OpenAI, Google…). Va indicato nella privacy policy di Livelapp e, dove serve, raccolto il consenso degli atleti.

## Per gli amministratori e gli sviluppatori

### Configurazione attuale
- **Server MCP:** Edge Function `mcp` (`supabase/functions/mcp/`), `verify_jwt = false`: il token viene verificato nella funzione. Ogni query usa il token del PT, quindi valgono le policy RLS dell'app. Solo ruolo `pt`.
- **Login:** OAuth 2.1 di Supabase Auth — https://supabase.com/dashboard/project/kxgaqnksylntokyrpaxp/auth/oauth-server: server attivo, Authorization Path `/oauth/consent`, registrazione dinamica dei client attiva.
- **Dominio:** Site URL https://livelup.pages.dev (unico dominio di produzione; `livelapp.iaconnect.it` è dismesso) — https://supabase.com/dashboard/project/kxgaqnksylntokyrpaxp/auth/url-configuration
- **Pagina di consenso:** `src/pages/auth/OAuthConsentPage.tsx`, rotta `/oauth/consent`. Mostra se le modifiche sono attive.
- **Scrittura:** `supabase/functions/mcp/catalogTools.ts` (strumenti) e `catalog.ts` (regole pure, testate in `src/lib/__tests__/mcpCatalog.test.ts`). Opt-in in `pt_profiles.mcp_write_enabled`; registro in `audit_logs`. Migration `20261129100000_mcp_write_optin_audit.sql`.
- **Discovery OAuth:** https://kxgaqnksylntokyrpaxp.supabase.co/.well-known/oauth-authorization-server/auth/v1
- **Metadati del server MCP:** https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp/.well-known/oauth-protected-resource
- **Codice:** https://github.com/pbaldassare/livelup (questo file: `docs/MCP.md`)

### Operazioni
- Deploy: `supabase functions deploy mcp --no-verify-jwt`
- Log della funzione: https://supabase.com/dashboard/project/kxgaqnksylntokyrpaxp/functions/mcp/logs
- Test: `npx -y @modelcontextprotocol/inspector` con l'URL del server.

### Da completare prima dell'apertura a tutti i PT
- Prova completa con un account PT reale (Claude o ChatGPT).
- Privacy policy aggiornata per l'invio di dati sanitari a servizi IA.
- Token limitato: oggi il token dato all'IA ha gli stessi permessi del PT se usato direttamente su Supabase, saltando opt-in e registro del server MCP (può anche accendere da solo `mcp_write_enabled`); limitarlo con policy RLS sul `client_id` dei token OAuth.
- Fasi successive della scrittura: assegnazioni (schede e programmi agli atleti), poi atleti (creazione, inviti, note). Protocolli avanzati nelle schede: serve condividere con la funzione la logica di `src/lib/protocols/`.
- Eliminare il client OAuth di prova "Verifica MCP Claude (test)" da Authentication → OAuth Server.

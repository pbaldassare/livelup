# Livelapp MCP — collegare un assistente IA (Personal Trainer)

Il server MCP di Livelapp permette a un Personal Trainer di chiedere a un assistente IA (Claude, ChatGPT, Gemini, Copilot, Cursor…) informazioni sui propri atleti e sul proprio catalogo (esercizi, schede, programmi). Di base è in **sola lettura**. Se il PT lo attiva, l'IA può anche lavorare al posto suo su quasi tutto ciò che il PT fa nell'app: l'elenco preciso è in [Modifiche](#modifiche-solo-se-il-pt-le-attiva).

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
3. Compare la pagina **"Autorizzi …?"** con l'elenco di cosa potrà leggere l'IA e se potrà anche modificare: premi **Autorizza**.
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
| `elenca_categorie_atleta` | Le categorie cliente del PT (In presenza, Online, Mix e personalizzate) |
| `richieste_collegamento` | Richieste di collegamento in attesa, ricevute o inviate |
| `cerca_colleghi` | Altri Professionisti a cui cedere un atleta o da aggiungere come collaboratori |
| `collaborazioni` | Atleti ceduti a colleghi e atleti ricevuti |
| `elenca_chat` | Chat 1:1 con gli atleti: ultimo messaggio e messaggi da leggere |
| `leggi_messaggi` | Ultimi messaggi della chat con un atleta |
| `elenca_coupon` | Coupon del PT e tipologie disponibili con i loro limiti |
| `elenca_pacchetti` | Pacchetti che il PT offre |
| `abbonamenti_atleta` | Pacchetti attivati per un atleta: sessioni, scadenza, prezzo |
| `pagamenti` | Piano Livelapp del PT e pagamenti alla piattaforma |
| `piani_nutrizione_atleta` | Piani nutrizionali di un atleta |
| `diario_alimentare_atleta` | Diario alimentare di un atleta in un giorno |
| `elenca_corsi` | Corsi del PT con stato, step e iscritti |

### Modifiche (solo se il PT le attiva)

In Livelapp: **Impostazioni → Visibilità → "Assistenti IA: permetti modifiche"**, poi **Salva**. Spento (default) gli strumenti qui sotto rispondono "Scrittura non attiva". Si può spegnere in qualsiasi momento: vale subito, senza ricollegare l'IA. L'interruttore è uno solo e vale per tutti e tre i gruppi.

**Catalogo** (non tocca gli atleti)

| Strumento | Cosa fa |
|---|---|
| `crea_esercizio` | Crea un esercizio privato (nome, categoria, gruppi muscolari, livello, descrizione, link video) |
| `modifica_esercizio` | Modifica un esercizio creato dal PT |
| `elimina_esercizio` | Elimina un esercizio creato dal PT, solo se non è usato in schede, corsi o allenamenti assegnati |
| `crea_scheda` | Crea una scheda con esercizi a serie standard e blocchi protocollo: EMOM, AMRAP, Superset, Tabata, HIIT, Ladder, Dead Ladder, RXT, Running Total, Ramping, Top Set + Back Off |
| `modifica_scheda` | Cambia i dati di una scheda o ne sostituisce l'elenco esercizi |
| `crea_programma` | Crea un programma di più settimane, ricorrente o giorno per giorno |

**Allenamenti assegnati** (l'atleta li vede nella sua app)

| Strumento | Cosa fa |
|---|---|
| `assegna_scheda` | Assegna una scheda principale a un atleta: un allenamento programmato per ogni data indicata, con scadenza e note facoltative |
| `assegna_programma` | Assegna un programma da una data di inizio. Ricorrente: crea la prima settimana, le successive le genera l'app. Giorno per giorno: deve iniziare di lunedì |
| `modifica_allenamento_assegnato` | Cambia titolo o note di un allenamento assegnato |
| `sposta_allenamento` | Sposta un allenamento non completato a un'altra data, con eventuale nuova scadenza |
| `annulla_assegnazione` | Toglie un allenamento assegnato, solo se non è completato e l'atleta non ha ancora registrato serie |
| `registra_serie` | Registra una serie svolta per conto dell'atleta (seduta in presenza): ripetizioni o secondi, carico, RPE |
| `completa_allenamento` | Segna un allenamento come completato per conto dell'atleta: scattano badge e sessioni del pacchetto |

**Atleti, collegamenti e collaboratori**

| Strumento | Cosa fa |
|---|---|
| `crea_atleta` | Crea l'account di un nuovo atleta e lo collega al PT. L'atleta riceve l'email di benvenuto con le credenziali. Vale il limite di atleti del piano |
| `invita_atleta` | Manda la richiesta di collegamento a un atleta già iscritto, cercandolo per email |
| `rispondi_richiesta_collegamento` | Accetta o rifiuta una richiesta ricevuta da un atleta |
| `aggiorna_atleta` | Cambia la categoria cliente, oppure mette in pausa o riattiva il coaching (solo il PT titolare) |
| `aggiungi_nota_atleta` | Aggiunge una nota sull'atleta, privata o condivisa con lui |
| `termina_collegamento` | Chiude il rapporto con un atleta: i suoi pacchetti con il PT vengono chiusi, lo storico resta |
| `cedi_atleta` / `richiama_atleta` | Cede un atleta a un collega, o lo riprende |
| `assegna_collaboratore` / `revoca_collaboratore` | Aggiunge o toglie un collega come collaboratore su un atleta |

**Messaggi**

| Strumento | Cosa fa |
|---|---|
| `invia_messaggio` | Invia un messaggio di testo nella chat 1:1 con uno o più atleti attivi (fino a 20) |

**Eventi, coupon, pacchetti**

| Strumento | Cosa fa |
|---|---|
| `crea_evento` | Crea un evento pubblico o riservato ai propri atleti, anche a numero chiuso |
| `crea_appuntamento` | Fissa un appuntamento con un atleta, se il PT è libero in quella fascia; si sincronizza con Google Calendar se collegato |
| `annulla_evento` | Annulla un evento o un appuntamento creato dal PT |
| `crea_coupon` | Crea un coupon da una tipologia, rispettandone i limiti; può valere per un pacchetto o per atleti precisi |
| `attiva_coupon` | Disattiva o riattiva un coupon |
| `crea_pacchetto` / `aggiorna_pacchetto` | Crea un pacchetto (a sessioni o a periodo), ne cambia nome, descrizione o prezzo, lo disattiva |
| `attiva_abbonamento` | Registra che un atleta ha attivato un pacchetto: da lì valgono sessioni o scadenza |

**Nutrizione e corsi**

| Strumento | Cosa fa |
|---|---|
| `crea_piano_nutrizione` | Crea per un atleta un piano con calorie e macro giornalieri, e volendo lo attiva |
| `attiva_piano_nutrizione` | Rende attivo un piano già creato |
| `crea_corso` | Crea un corso in bozza, gratuito o a pagamento |
| `aggiungi_step_corso` | Aggiunge uno step: lista di esercizi oppure video |
| `pubblica_corso` | Pubblica un corso o lo riporta in bozza |
| `assegna_corso` | Iscrive a un corso uno o più atleti |

Regole:
- **Stessa logica dell'app.** Dove il sito ha una funzione in `src/lib/api`, l'IA usa quella, con il token del PT: stessi controlli, stessi limiti, stesse policy del database. Coupon, pacchetti, abbonamenti e appuntamenti nel sito sono salvati dalle pagine: per questi `businessTools.ts` scrive le stesse righe con le stesse regole, e va tenuto allineato a mano.
- **Conferma.** Gli strumenti che arrivano a un'altra persona (assegnazioni, messaggi, inviti, eventi, coupon, cessioni) e quelli che non si annullano (completare, terminare, cancellare) sono marcati perché l'assistente chieda conferma al PT. La conferma la mostra l'assistente: Livelapp non può imporla.
- **Niente denaro.** Nessuno strumento addebita, incassa o avvia un pagamento. `attiva_abbonamento` registra solo l'accordo tra PT e atleta; il piano Livelapp del PT si cambia dal sito.
- **Decisioni del PT.** Prezzi, sconti, calorie e macro li indica il PT: l'assistente è istruito a non proporli da sé.
- **Cosa l'IA non fa:** chat di gruppo e allegati; modificare o cancellare messaggi; modificare step, esercizi o iscrizioni di un corso già creato; alimenti, ricette e obiettivi per pasto della nutrizione; blog; foto e misurazioni dei progressi; cancellare un allenamento con serie già registrate; riaprire un allenamento completato; riattivare un collegamento terminato.
- **Schede:** se una scheda contiene già dei protocolli, per riscriverne gli esercizi serve una conferma esplicita (`sostituisci_protocolli`), perché le regolazioni fatte dall'app si perdono. Le schede che usano i blocchi a circuito dell'editor si modificano solo dall'app.
- **Niente doppioni:** stesso nome di un esercizio, scheda o programma già del PT → l'IA riceve l'ID di quello esistente. Un programma già assegnato a un atleta non si riassegna.
- **Riservatezza:** gli esercizi creati dall'IA restano privati, i video sono solo link `https://`, la password provvisoria di un nuovo atleta non passa mai dall'IA.
- **Registro:** ogni modifica finisce in `audit_logs` (azione `mcp.<strumento>`, con il `client_id` dell'assistente).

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
- Con le modifiche attive: "Assegna la scheda Core a Marco per lunedì e giovedì della prossima settimana."
- Con le modifiche attive: "Aggiungi a Giulia una nota privata: dolore alla spalla destra, evitare le spinte sopra la testa."
- Con le modifiche attive: "Crea una scheda con un EMOM da 10 minuti di burpees e poi un superset di trazioni e piegamenti, 4 serie."
- Con le modifiche attive: "Sposta l'allenamento di Marco da giovedì a sabato."
- Con le modifiche attive: "Scrivi a Luca e Giulia: domani la sala apre alle 9."
- Con le modifiche attive: "Fissa un appuntamento con Marco martedì dalle 18 alle 19."
- Con le modifiche attive: "Attiva a Giulia il pacchetto da 10 sessioni da oggi."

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
| "Hai raggiunto il limite del tuo piano" | Il piano del PT non permette altri atleti: si aggiorna da Pagamenti. |
| "Un programma giorno per giorno deve iniziare di lunedì" | Scegli un lunedì come data di inizio. |
| "L'atleta ha già registrato delle serie" | L'IA non cancella lavoro già fatto: annulla l'allenamento dall'app. |

## Privacy
I dati letti dall'IA (compresi infortuni e note di salute degli atleti) e quelli che il PT le detta (per esempio nome ed email di un nuovo atleta) vengono inviati al fornitore dell'assistente scelto dal PT (Anthropic, OpenAI, Google…). Va indicato nella privacy policy di Livelapp e, dove serve, raccolto il consenso degli atleti.

## Per gli amministratori e gli sviluppatori

### Configurazione attuale
- **Server MCP:** Edge Function `mcp` (`supabase/functions/mcp/`), `verify_jwt = false`: il token viene verificato nella funzione. Ogni query usa il token del PT, quindi valgono le policy RLS dell'app. Solo ruolo `pt`.
- **Login:** OAuth 2.1 di Supabase Auth — https://supabase.com/dashboard/project/kxgaqnksylntokyrpaxp/auth/oauth-server: server attivo, Authorization Path `/oauth/consent`, registrazione dinamica dei client attiva.
- **Dominio:** Site URL https://livelup.pages.dev (unico dominio di produzione; `livelapp.iaconnect.it` è dismesso) — https://supabase.com/dashboard/project/kxgaqnksylntokyrpaxp/auth/url-configuration
- **Pagina di consenso:** `src/pages/auth/OAuthConsentPage.tsx`, rotta `/oauth/consent`. Mostra se le modifiche sono attive.
- **Scrittura:** opt-in in `pt_profiles.mcp_write_enabled`, registro in `audit_logs` (migration `20261129100000_mcp_write_optin_audit.sql`). Catalogo: `catalogTools.ts` + `catalog.ts` (regole pure, test in `src/lib/__tests__/mcpCatalog.test.ts`). Allenamenti, atleti, collegamenti: `athleteTools.ts`. Messaggi: `messageTools.ts`. Eventi, coupon, pacchetti: `businessTools.ts`. Nutrizione e corsi: `contentTools.ts`.
- **Codice del sito dentro la funzione:** gli strumenti non riscrivono la logica del sito: usano le funzioni di `src/lib/api` elencate in `appEntry.ts` (compresi i parametri dei protocolli, da `src/lib/import/schedeImport.ts`). Icone, lettore Excel e `src/lib/native.ts` sono sostituiti da segnaposto (`appStub.cjs`, `appNative.js`). `scripts/build-mcp-app.mjs` le impacchetta in `app.gen.js` (generato, fuori da git) e `makeApp(client)` le lega al client Supabase della singola richiesta. Se cambia `src/lib/api`, basta ripubblicare la funzione. Test in `src/lib/__tests__/mcpApp.test.ts`.
- **Discovery OAuth:** https://kxgaqnksylntokyrpaxp.supabase.co/.well-known/oauth-authorization-server/auth/v1
- **Metadati del server MCP:** https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp/.well-known/oauth-protected-resource
- **Codice:** https://github.com/pbaldassare/livelup (questo file: `docs/MCP.md`)

### Operazioni
- Deploy: `npm run deploy:mcp` (rigenera `app.gen.js`, poi `supabase functions deploy mcp --no-verify-jwt`). Non usare il solo comando `supabase`: pubblicherebbe un `app.gen.js` vecchio o mancante.
- Log della funzione: https://supabase.com/dashboard/project/kxgaqnksylntokyrpaxp/functions/mcp/logs
- Test: `npx -y @modelcontextprotocol/inspector` con l'URL del server.

### Da completare prima dell'apertura a tutti i PT
- Prova completa con un account PT reale (Claude o ChatGPT).
- Privacy policy aggiornata per l'invio di dati sanitari a servizi IA.
- Token limitato: oggi il token dato all'IA ha gli stessi permessi del PT se usato direttamente su Supabase, saltando opt-in e registro del server MCP (può anche accendere da solo `mcp_write_enabled`); limitarlo con policy RLS sul `client_id` dei token OAuth.
- Notifiche all'atleta (assegnazioni, appuntamenti, coupon, abbonamenti): la funzione inserisce la stessa riga `notifications` del sito, ma la policy attuale permette a un utente di inserire solo notifiche per sé. Da verificare se all'atleta arrivano (vale anche per le stesse azioni fatte dal sito).
- Numero di strumenti: sono 62. Alcuni assistenti scelgono peggio con elenchi così lunghi: se succede, valutare di dividere il server in due (lettura e gestione).
- Eliminare il client OAuth di prova "Verifica MCP Claude (test)" da Authentication → OAuth Server.

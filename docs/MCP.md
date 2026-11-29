# Livelapp e il tuo assistente IA — guida completa

Puoi collegare a Livelapp un assistente IA (Claude, ChatGPT, Gemini, Copilot, Cursor…) e parlargli come a un collaboratore: gli chiedi come stanno andando i tuoi atleti, gli fai preparare una scheda, assegnare un allenamento, scrivere a un atleta. Il collegamento si chiama **MCP**.

Questa guida spiega come collegarlo, cosa puoi chiedergli e cosa non può fare. In fondo c'è l'appendice tecnica per chi gestisce Livelapp.

## 1. In breve

| Cosa | Valore |
|---|---|
| Indirizzo da dare all'assistente (uguale per tutti) | `https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp` |
| Sito Livelapp (login e autorizzazione) | https://livelup.pages.dev |
| Chi può usarlo | Solo account **Personal Trainer** |
| Cosa vede l'assistente | Quello che vedi tu nell'app: i tuoi atleti attivi, come titolare o collaboratore |
| Cosa può fare | Di base solo leggere. Se lo permetti tu, anche lavorare al posto tuo |

## 2. Cosa serve

- Un account **PT** attivo su Livelapp.
- Un assistente IA che accetta i **connettori MCP personalizzati**: Claude (piani a pagamento), ChatGPT (modalità sviluppatore, piani a pagamento), Claude Code, Cursor, VS Code con Copilot, Gemini CLI.

## 3. Come collegarlo

I passi sono gli stessi per tutti gli assistenti:

1. Nell'assistente aggiungi un connettore e incolla l'indirizzo del punto 1.
2. L'assistente apre il browser sulla pagina di accesso di Livelapp: entra con email e password del tuo account PT.
3. Compare la pagina **"Autorizzi …?"**, che elenca cosa l'assistente potrà leggere e se potrà anche modificare: premi **Autorizza**.
4. Torni all'assistente, già collegato. Il collegamento resta attivo finché non lo rimuovi.

Le voci di menu degli assistenti cambiano spesso: se non le trovi, cerca "connettore personalizzato", "connector" o "MCP".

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

## 4. Permettere le modifiche

Appena collegato, l'assistente può **solo leggere**. Per fargli fare delle cose al posto tuo:

1. In Livelapp vai in **Impostazioni → Visibilità**.
2. Accendi **"Assistenti IA: permetti modifiche"** e premi **Salva**.

L'interruttore è uno solo e vale per tutte le azioni del punto 5. Puoi spegnerlo quando vuoi: vale subito, senza ricollegare l'assistente.

## 5. Cosa puoi chiedergli

### Leggere (sempre)

| Area | Cosa può dirti |
|---|---|
| **Atleti** | Chi sono i tuoi atleti attivi; profilo, obiettivi, livello, infortuni e note di salute di ciascuno; le tue note; le richieste di collegamento in attesa. |
| **Allenamenti** | Gli allenamenti assegnati a un atleta, con blocchi, esercizi e serie registrate (ripetizioni, peso, RPE). |
| **Progressi** | Le misurazioni nel tempo: peso, percentuale di grasso, circonferenze, sonno, energia, umore, stress. |
| **Catalogo** | Il tuo archivio esercizi, le tue schede e i tuoi programmi. |
| **Agenda** | Appuntamenti ed eventi, e i tuoi numeri di sintesi. |
| **Messaggi** | Le chat con gli atleti e i messaggi ancora da leggere. |
| **Colleghi** | Gli atleti che hai ceduto o ricevuto, e i colleghi a cui puoi cederne uno. |
| **Coupon e pacchetti** | I tuoi coupon, i pacchetti che offri e quelli attivati per ogni atleta. |
| **Pagamenti** | Il tuo piano Livelapp e i pagamenti alla piattaforma. |
| **Nutrizione e corsi** | Piani e diario alimentare di un atleta; i tuoi corsi con step e iscritti. |

### Fare al posto tuo (con le modifiche attive)

| Area | Cosa può fare |
|---|---|
| **Esercizi** | Creare un esercizio nel tuo archivio. Modificare o eliminare quelli creati da te. |
| **Schede** | Creare una scheda con esercizi a serie standard e con protocolli: EMOM, AMRAP, Superset, Tabata, HIIT, Ladder, Dead Ladder, RXT, Running Total, Ramping, Top Set + Back Off. Modificare una scheda. |
| **Programmi** | Creare un programma di più settimane, ricorrente o giorno per giorno. |
| **Allenamenti** | Assegnare una scheda o un programma a un atleta. Cambiare titolo o note di un allenamento, spostarlo a un'altra data, annullarlo. Registrare le serie svolte in una seduta in presenza e segnare l'allenamento come completato. |
| **Atleti** | Creare un nuovo atleta (riceve l'email con le credenziali) o invitarne uno già iscritto. Accettare o rifiutare le richieste di collegamento. Cambiare categoria, mettere in pausa, riattivare. Aggiungere note private o condivise. Chiudere il rapporto. |
| **Colleghi** | Cedere un atleta a un collega o riprenderlo. Aggiungere o togliere un collaboratore su un atleta. |
| **Messaggi** | Inviare un messaggio di testo a uno o più atleti (fino a 20 alla volta). |
| **Agenda** | Creare un evento, fissare un appuntamento con un atleta, annullarli. |
| **Coupon** | Creare un coupon nei limiti della tipologia scelta, disattivarlo o riattivarlo. |
| **Pacchetti** | Creare un pacchetto, cambiarne nome, descrizione o prezzo, disattivarlo. Registrare che un atleta ha attivato un pacchetto. |
| **Nutrizione** | Creare per un atleta un piano con calorie e macro, e attivarlo. |
| **Corsi** | Creare un corso, aggiungere step con esercizi o video, pubblicarlo, iscrivere gli atleti. |

## 6. Esempi di richieste

Per leggere:
- "Elenca i miei atleti."
- "Come sta andando Marco nelle ultime 4 settimane?"
- "Quali atleti non completano un allenamento da più di 10 giorni?"
- "Confronta il peso di Giulia di settembre e di novembre."
- "Cosa ho in agenda giovedì?"
- "Riassumi l'ultimo allenamento di Luca: carichi e RPE."
- "Che schede ho per le gambe?"

Per fare, con le modifiche attive:
- "Crea una scheda Core da 5 esercizi, 3 serie da 30 secondi, recupero 45 secondi."
- "Crea una scheda con un EMOM da 10 minuti di burpees e poi un superset di trazioni e piegamenti, 4 serie."
- "Crea un programma di 4 settimane, lunedì-mercoledì-venerdì, che alterna le schede Spinta e Tirata."
- "Assegna la scheda Core a Marco per lunedì e giovedì della prossima settimana."
- "Sposta l'allenamento di Marco da giovedì a sabato."
- "Scrivi a Luca e Giulia: domani la sala apre alle 9."
- "Fissa un appuntamento con Marco martedì dalle 18 alle 19."
- "Attiva a Giulia il pacchetto da 10 sessioni da oggi."
- "Aggiungi a Giulia una nota privata: dolore alla spalla destra, evitare le spinte sopra la testa."

## 7. Cosa non può fare

- **Muovere denaro:** non addebita, non incassa, non avvia pagamenti. Attivare un pacchetto registra solo l'accordo tra te e l'atleta. Il tuo piano Livelapp si cambia dal sito.
- Usare le chat di gruppo, mandare allegati, modificare o cancellare messaggi.
- Modificare gli step di un corso già creato, o alimenti, ricette e obiettivi per pasto della nutrizione.
- Cancellare un allenamento in cui l'atleta ha già registrato serie, o riaprire un allenamento completato.
- Riattivare un rapporto che è stato chiuso.
- Toccare il blog, le foto e le misurazioni dei progressi.
- Riscrivere senza la tua conferma gli esercizi di una scheda che contiene già dei protocolli; le schede che usano i blocchi a circuito dell'editor si modificano solo dall'app.

## 8. Le tue garanzie

- **Stesse regole dell'app.** Valgono il limite di atleti del tuo piano e gli stessi permessi: l'assistente non può fare nulla che tu non possa fare dall'app.
- **Tutto registrato.** Ogni modifica fatta dall'assistente viene salvata in un registro.
- **Conferma.** Prima delle azioni che arrivano a un'altra persona (assegnazioni, messaggi, inviti, eventi, coupon, cessioni) e di quelle che non si annullano (chiudere un rapporto, completare un allenamento, cancellare), l'assistente è istruito a chiederti conferma. Rileggi sempre nomi, date e testo prima di dire sì. La conferma la mostra l'assistente: Livelapp non può imporla.
- **Decidi tu i numeri.** Prezzi, sconti, calorie e macro li indichi tu: l'assistente è istruito a non proporli da sé.
- **Niente doppioni.** Se esiste già un esercizio, una scheda o un programma con lo stesso nome, l'assistente te lo segnala.
- **Riservatezza.** Gli esercizi creati dall'assistente restano privati. La password provvisoria di un nuovo atleta non passa mai dall'assistente.

## 9. Scollegare l'assistente

- Per fermare solo le modifiche: spegni l'interruttore del punto 4.
- Per scollegarlo del tutto: rimuovi il connettore Livelapp dall'assistente.

## 10. Problemi frequenti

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

## 11. Privacy

Quello che l'assistente legge (compresi infortuni, note di salute e chat degli atleti) e quello che gli detti (per esempio nome ed email di un nuovo atleta, o il testo di un messaggio) viene inviato al fornitore dell'assistente che hai scelto (Anthropic, OpenAI, Google…). Va indicato nella privacy policy di Livelapp e, dove serve, raccolto il consenso degli atleti.

---

## Appendice tecnica (per chi gestisce Livelapp)

### Elenco degli strumenti

Sono 62. Quelli di lettura funzionano sempre; quelli di scrittura rispondono "Scrittura non attiva" finché il PT non accende l'interruttore.

**Lettura**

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

**Scrittura**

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

### Regole tecniche

Le regole per il PT sono ai punti 7 e 8. In più:

- **Stessa logica dell'app.** Dove il sito ha una funzione in `src/lib/api`, l'IA usa quella, con il token del PT: stessi controlli, stessi limiti, stesse policy del database. Coupon, pacchetti, abbonamenti e appuntamenti nel sito sono salvati dalle pagine: per questi `businessTools.ts` scrive le stesse righe con le stesse regole, e va tenuto allineato a mano.
- **Registro:** ogni modifica finisce in `audit_logs` (azione `mcp.<strumento>`, con il `client_id` dell'assistente).
- **Conferma:** gli strumenti che arrivano a un'altra persona hanno `openWorldHint`, quelli che non si annullano `destructiveHint`, quelli di lettura `readOnlyHint`: sono queste etichette a far chiedere conferma all'assistente.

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
- **Revoca dal lato admin:** Supabase → Authentication → OAuth Server (https://supabase.com/dashboard/project/kxgaqnksylntokyrpaxp/auth/oauth-server) mostra i client registrati e permette di eliminarli.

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

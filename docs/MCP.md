# Livelapp MCP — collegare un assistente IA (Personal Trainer)

Il server MCP di Livelapp permette a un PT di chiedere a un assistente IA (Claude, ChatGPT, Gemini, Copilot, Cursor…) informazioni sui propri atleti, in **sola lettura**.

**URL del server (uguale per tutti i client):**

```
https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp
```

- Trasporto: Streamable HTTP. Autenticazione: OAuth 2.1 (login Livelapp), il client si registra da solo.
- Solo account **Personal Trainer**. Admin e atleti ricevono un errore.
- L'IA vede solo ciò che il PT vede nell'app: i suoi atleti attivi (titolare o collaboratore).

## Cosa può fare l'IA

| Strumento | Cosa restituisce |
|---|---|
| `elenca_atleti` | Atleti attivi con ID, nome, email, relazione (titolare/collaboratore) |
| `scheda_atleta` | Profilo, obiettivi, livello, infortuni, note di salute, note del PT |
| `allenamenti_atleta` | Allenamenti assegnati (filtri: stato, date) |
| `dettaglio_allenamento` | Blocchi, esercizi prescritti, serie registrate (reps, peso, RPE) |
| `progressi_atleta` | Misurazioni nel tempo (peso, % grasso, circonferenze, sonno, umore…) |
| `agenda` | Appuntamenti ed eventi (default: prossimi 14 giorni) |
| `statistiche_pt` | Atleti attivi, allenamenti, richieste, messaggi non letti, eventi |

Esempi di domande: *"Come sta andando Marco nelle ultime 4 settimane?"*, *"Quali atleti non completano allenamenti da più di 10 giorni?"*, *"Cosa ho in agenda giovedì?"*.

## Come collegarsi

Al primo utilizzo il client apre il browser sulla pagina di accesso Livelapp: fai login con l'account PT e premi **Autorizza**. Le voci di menu dei client cambiano spesso: se non le trovi, cerca "connettore personalizzato" o "MCP".

### Claude (claude.ai, app desktop e mobile)
1. **Impostazioni → Connettori → Aggiungi connettore personalizzato**.
2. Nome `Livelapp`, URL del server sopra → **Aggiungi** → **Connetti** → login e **Autorizza**.
3. In una chat, attiva Livelapp dal menu strumenti. (Richiede un piano che supporti i connettori personalizzati.)

### ChatGPT
1. **Impostazioni → App e connettori → Avanzate** → attiva la **modalità sviluppatore**.
2. **Crea** connettore: nome `Livelapp`, URL del server, autenticazione **OAuth** → login e **Autorizza**.
3. In chat, abilita il connettore dal menu "+". (Disponibile solo su alcuni piani.)

### Claude Code
```bash
claude mcp add --transport http livelapp https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp
```
Poi in Claude Code digita `/mcp`, scegli `livelapp` → **Authenticate**.

### Cursor — `~/.cursor/mcp.json`
```json
{ "mcpServers": { "livelapp": { "url": "https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp" } } }
```

### VS Code (GitHub Copilot) — `.vscode/mcp.json`
```json
{ "servers": { "livelapp": { "type": "http", "url": "https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp" } } }
```

### Gemini CLI — `~/.gemini/settings.json`
```json
{ "mcpServers": { "livelapp": { "httpUrl": "https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp" } } }
```
Poi `/mcp auth livelapp`.

## Revocare l'accesso
Rimuovi il connettore dal client IA. Lato Livelapp, gli admin vedono e possono eliminare i client registrati in Supabase → **Authentication → OAuth Server**.

## Privacy
I dati restituiti (compresi infortuni e note di salute) vengono inviati al fornitore del servizio IA scelto dal PT. Da indicare nella privacy policy.

## Per gli sviluppatori
- Codice: `supabase/functions/mcp/` (`verify_jwt = false`, token verificato nella funzione), consenso `src/pages/auth/OAuthConsentPage.tsx`.
- Deploy: `supabase functions deploy mcp --no-verify-jwt`.
- Supabase: Authentication → OAuth Server attivo, Authorization Path `/oauth/consent`, registrazione dinamica attiva. La pagina di consenso è **Site URL + `/oauth/consent`**: il dominio del Site URL deve servire il frontend aggiornato.
- Test: `npx -y @modelcontextprotocol/inspector` con l'URL del server.

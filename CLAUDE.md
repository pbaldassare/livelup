# CLAUDE.md — Contesto progetto LIVELLAPP

> **Per Claude (Claude Code / Claude.ai con accesso al repo):** leggi **tutto** questo file all'inizio di ogni sessione prima di modificare codice, schema DB o configurazioni. È la fonte di verità sul progetto.
>
> **Per il team:** aggiorna questo file quando cambiano architettura, regole critiche, task aperti o workflow. Esiste anche `CURSOR.md` con lo stesso contenuto per Cursor — tienili allineati.

---

## Istruzioni per Claude

1. **Prima di ogni task:** rileggi le sezioni *Panoramica*, *Regole critiche* e *Task aperti* rilevanti.
2. **Lingua UI:** italiano. **Stati DB:** inglese (`active`, `pending`, `completato`…). Non mescolare.
3. **Backend:** unico database **`kxgaqnksylntokyrpaxp`** (Supabase, eu-central-1). Il vecchio progetto `uiowzycolsmgcsvihmhy` non si usa più.
4. **Scope minimo:** cambia solo ciò che serve; rispetta convenzioni esistenti in `src/`.
5. **Dopo modifiche workout:** verifica la checklist qualità (sezione 15, regola 7).
6. **Nuove migration SQL:** sempre GRANT + RLS + policy.
7. **Non toccare** file auto-generati (elenco in sezione 15).

### Comandi locali

```bash
npm install          # oppure: bun install
npm run dev          # oppure: bun run dev  → Vite su :8080
npx vitest run       # oppure: bunx vitest run
```

### Link utili

| Risorsa | URL / valore |
|---|---|
| Repo | https://github.com/pbaldassare/elevate-roles-hub.git |
| Deploy frontend (Cloudflare Pages) | https://livelup.pages.dev |
| Database (unico) | `kxgaqnksylntokyrpaxp` — https://kxgaqnksylntokyrpaxp.supabase.co (Livelapp, eu-central-1). Il vecchio `uiowzycolsmgcsvihmhy` non si usa più |
| Branch principale | `main` |

---

## 1. PANORAMICA PROGETTO

- **Nome:** Livelapp (display name UI; identificatori interni/legacy possono ancora usare "LIVELLAPP")
- **Scopo:** piattaforma fitness italiana modulare che sostituisce CRM, builder schede, chat, calendario, pagamenti e gamification con un unico sistema integrato per Personal Trainer e Atleti.
- **Ruoli** (rigidi, non mescolabili):
  - **Admin** — solo web (`/admin`) — gestisce piattaforma, PT, cataloghi, corsi, pagamenti
  - **PT** (Personal Trainer) — dashboard web (`/pt`) + PWA (`/pt/app`) — gestisce atleti, schede, calendario, blog, coupon
  - **Atleta** — solo PWA (`/app`) — si allena, traccia progressi, chatta col PT, scopre eventi
- **Stato:** MVP avanzato, quasi production-ready. Flussi core completi; integrazioni reali (Stripe live, email transazionali, trigger push) ancora pending.
- **Lingua:** UI in **italiano** ("Attività", "Calisthenics", "Professionista"). Identificatori di stato nel DB in **inglese**. Localizza solo nel layer UI.

---

## 2. TECH STACK

| Layer | Tech |
|---|---|
| Framework | React 18 + Vite 5 + TypeScript 5 |
| Styling | Tailwind CSS v3 + shadcn/ui + CSS variables (token semantici) |
| Routing | react-router-dom v6 |
| State / Data | TanStack Query (React Query) + Supabase realtime |
| Backend | **Supabase `kxgaqnksylntokyrpaxp`** — Postgres, Auth, Storage, Edge Functions, Realtime |
| Auth | Supabase Auth (email/password + Google OAuth) |
| Animations | Framer Motion |
| Charts | Recharts |
| Forms | react-hook-form + zod |
| PWA | Workbox (precache, offline, prompt aggiornamento) |
| Maps | Google Maps JS API + Places API |
| Push | Web Push API + Service Worker + Edge Function `send-push-notification` |
| AI | Kimi (Moonshot) — import schede PT; BeeBot in UI non è ancora collegato |
| Testing | Vitest + React Testing Library; Playwright (via shell) |
| Icons | lucide-react |

---

## 3. STRUTTURA FILE E CARTELLE

```
src/
├── App.tsx                      # Route root (admin/pt/atleta/public) + ProtectedRoute
├── main.tsx                     # Bootstrap React, QueryClient, AuthProvider
├── index.css                    # Design tokens (--app-*, --pt-*, --admin-*)
│
├── assets/                      # Logo SVG e asset brand
├── components/
│   ├── admin/                   # Widget solo admin (CourseBuilder, SubscriptionPlanForm)
│   ├── app/                     # Componenti PWA atleta (workout player, chat, calendario)
│   │   ├── GuidedWorkoutFlow.tsx       # Runner allenamento interattivo
│   │   ├── SetTracker.tsx              # Log set-by-set con RPE
│   │   ├── AtletaEmomPlayer.tsx        # Player protocollo EMOM
│   │   ├── AtletaTimedRoundsPlayer.tsx # Player AMRAP / timed rounds
│   │   ├── NextExercisePreview.tsx     # Anteprima esercizio in pausa
│   │   ├── PTAppPageShell.tsx          # Shell mobile PT PWA
│   │   ├── PTMoreDrawer.tsx            # Drawer "altro" PT PWA
│   │   └── MobileNav.tsx               # Tab bar inferiore
│   ├── auth/                    # ProtectedRoute, RequireUserName
│   ├── common/                  # EmptyState, PermissionGate, LoadingSpinner, ImageUpload
│   ├── dashboard/               # PageHeader, DataTable, DetailSheet, KPICard (PT/Admin web)
│   ├── exercises/               # ExerciseDetailDialog
│   ├── layouts/
│   │   ├── AdminLayout.tsx
│   │   ├── PTDashboardLayout.tsx        # Sidebar PT web, redirect mobile → /pt/app
│   │   ├── AppLayout.tsx                # Layout PWA atleta + PT
│   │   └── PublicLayout.tsx
│   ├── notifications/           # NotificationDropdown
│   ├── protocols/               # ProtocolInfoPopover (standard/emom/amrap/superset/hiit)
│   ├── pt/                      # Widget dashboard PT
│   ├── pwa/                     # InstallBanner, PWAUpdatePrompt
│   ├── reviews/                 # PTReviewForm, AtletaReviewsHistory
│   ├── settings/                # PushNotificationToggle
│   ├── shared/                  # WorkoutHistoryList (condiviso PT/atleta)
│   ├── skeletons/               # Placeholder shimmer
│   └── ui/                      # Primitivi shadcn/ui (non modificare aggressivamente)
│
├── hooks/
│   ├── useAuth.tsx              # Sessione + risoluzione ruolo (lastGoodRoleRef)
│   ├── usePermissions.tsx       # ROLE_ACCESS_MATRIX
│   ├── useAtletaStatus.tsx      # Stato collegato / premium
│   ├── usePTSurface.tsx         # PT 'web' vs 'app'; mappa /pt/* → /pt/app/*
│   ├── usePTHomeData.tsx, usePTStats.tsx, useAdminStats.tsx
│   ├── usePushNotifications.tsx, useRealtimeNotifications.tsx, useNotifications.tsx
│   ├── usePWAUpdate.tsx, useInstallPrompt.tsx
│   ├── useTeammates.tsx, useConnectionRequest.tsx, usePTConnectionRequests.tsx
│   └── use-mobile.tsx, use-toast.ts
│
├── lib/
│   ├── api/                     # Accesso dati Supabase tipizzato
│   │   ├── connections.ts       # Ciclo vita connessione PT-Atleta
│   │   ├── discovery.ts         # Ricerca PT, filtri, distanza
│   │   ├── messages.ts          # Chat CRUD + realtime
│   │   ├── programs.ts          # Programmi multi-settimana
│   │   ├── templateLoader.ts    # Caricamento template + esercizi
│   │   └── workouts.ts          # CRUD workout, completamento, log
│   ├── protocols/               # Logica protocolli (emom, amrap, superset, timedRounds)
│   ├── coupons.ts, setsData.ts, safeStorage.ts, utils.ts
│
├── pages/
│   ├── Index.tsx                # Redirect home per ruolo
│   ├── admin/                   # 17 pagine admin
│   ├── atleta/                  # 22 pagine PWA atleta
│   ├── pt/                      # Dashboard PT + pagine PT PWA (PTApp* con embedded=true)
│   ├── auth/AuthPage.tsx        # Login/signup (param ref + coupon)
│   └── public/                  # Landing, Blog, PTDiscovery, PTProfile, Install
│
├── integrations/supabase/
│   ├── client.ts                # ⚠️ AUTO-GENERATO — non modificare
│   └── types.ts                 # ⚠️ AUTO-GENERATO — non modificare
│
├── types/
│   ├── roles.ts                 # AppRole, ROLE_ACCESS_MATRIX, getHomeRoute()
│   └── database.ts              # Alias tipi dominio
│
└── test/                        # Setup Vitest + test esempio

supabase/
├── config.toml                  # Config CLI / deploy Edge Functions
├── functions/                   # Edge Functions
└── migrations/                  # Migration SQL (timestampate)

public/
├── sw.js, offline.html, livellapp-icon.svg, robots.txt
```

---

## 4. SCHEMA DATABASE

### Tabelle core (RLS su tutte)

| Tabella | Scopo | Colonne chiave |
|---|---|---|
| `profiles` | Profilo base (join `auth.users`) | `user_id`, `email`, `full_name`, `avatar_url`, `city` |
| `user_roles` | Assegnazione ruolo (separata da profiles) | `user_id`, `role` (`admin`/`pt`/`atleta`) |
| `permissions` | Flag capability granulari | |
| `pt_profiles` | Info PT | `user_id`, `status`, `bio`, `pt_types`, `rating_avg`, `max_athletes` |
| `atleta_profiles` | Info atleta | `user_id`, `status`, `goals`, `fitness_level` |
| `professional_profiles` | Nutrizionisti, fisioterapisti | separato da PT |
| `pt_atleta_connections` | Multi-PT: più active per atleta + `is_primary` | `pt_user_id`, `atleta_user_id`, `status`, `requested_by`, `is_primary` |
| `pt_packages`, `atleta_pt_subscriptions` | Pacchetti PT e abbonamenti atleta | decremento sessioni automatico |
| `pt_reviews`, `pt_athlete_notes`, `pt_favorite_exercises` | Recensioni, note, preferiti | |

### Workout

| Tabella | Scopo |
|---|---|
| `exercises` | Libreria globale (admin) + privata (PT) |
| `workout_templates`, `template_blocks`, `template_exercises` | Template PT |
| `workout_programs`, `program_schedules`, `program_assignments` | Programmi multi-settimana |
| `workouts` | Attività assegnata (`attivo`/`completato`/`scaduto`) |
| `workout_blocks`, `workout_exercises` | Struttura per-workout (copia da template) |
| `workout_logs` | Log per set (reps, peso, durata, RPE) |

### Chat, calendario, gamification, pagamenti

- **Chat/calendario:** `chats`, `messages`, `calendar_events`, `event_types`, `event_participants`, `event_comments`, `notifications`, `push_subscriptions`
- **Gamification:** `badges`, `atleta_badges`, `cheers`, `progress_tracking`, `progress_photos`
- **Contenuti:** `courses`, `course_sessions`, `course_enrollments`, `blog_posts`
- **Pagamenti:** `coupon_templates`, `coupons`, `subscription_plans`, `subscriptions`, `payments`
- **Supporto:** `support_tickets`, `ticket_messages`, `audit_logs`, `platform_settings`

### Storage buckets

| Bucket | Pubblico | Uso |
|---|---|---|
| `avatars`, `cover-images`, `pt-gallery`, `pt-certificates` | ✅ | Profili, gallery PT |
| `exercise-images`, `exercise-videos`, `event-covers` | ✅ | Media esercizi/eventi |
| `progress-photos`, `athlete-documents` | ❌ | Dati privati atleta |

**Convenzione path:** prefissa sempre con `${user.id}/` per RLS.

### Funzioni DB chiave (SECURITY DEFINER)

`has_role`, `get_my_role`, `are_connected`, `can_atleta_review_pt`, `get_admin_stats`, `get_pt_stats`, `get_weekly_workout_stats`, `count_unread_messages`, `pt_save_workout_log`, `is_premium`, `get_sessions_remaining`

### Trigger chiave

`handle_new_user_role`, `update_atleta_status_on_connection`, `set_atleta_primary_pt`, `get_atleta_active_pts`, `update_pt_rating`, `check_and_award_badges`, `decrement_subscription_session`, `create_message_notification`, `create_connection_notification`

---

## 5. ROUTING E NAVIGAZIONE

| Superficie | Prefisso | Route guard |
|---|---|---|
| Pubblico | `/`, `/install`, `/blog/:slug`, `/pt-discovery`, `/pt/:slug`, `/auth` | — |
| Admin | `/admin/*` | `AdminRoute` |
| PT web | `/pt/*` | `PTDashboardRoute` (redirect mobile → `/pt/app/*`) |
| PT PWA | `/pt/app/*` | `PTAppRoute` |
| Atleta PWA | `/app/*` | `AtletaRoute` |

**Override:** `?view=web` forza layout PT web anche su mobile (test/dev).

**File ruoli:** `src/types/roles.ts` — `AppRole`, `ROLE_ACCESS_MATRIX`, `getHomeRoute()`.

---

## 6. COMPONENTI CHIAVE

| Componente | Ruolo | Scopo |
|---|---|---|
| `GuidedWorkoutFlow` | Atleta | Runner allenamento end-to-end con timer e resume |
| `SetTracker` | Atleta | Log per set con RPE e note |
| `AtletaEmomPlayer` / `AtletaTimedRoundsPlayer` | Atleta | Player protocolli specializzati |
| `NextExercisePreview` | Atleta | Anteprima esercizio in pausa |
| `PTAppPageShell` | PT PWA | Header sticky, safe-area, wrapper mobile |
| `ProtectedRoute` + route guards | Auth | Protezione per ruolo |
| `PermissionGate`, `ConnectedAtletaGate` | Auth | Gating inline |
| `DataTable`, `DetailSheet`, `PageHeader` | Dashboard | Blocchi riusabili PT/Admin |
| `ChatList` / `ChatMessages` | Entrambi | Chat realtime |
| `PWAUpdatePrompt` / `InstallBanner` | PWA | Update e installazione |

---

## 7. GESTIONE STATO

- **Server state:** TanStack Query — letture via `useQuery` in `src/hooks/` o pagine; mutazioni con `useMutation` + `invalidateQueries`.
- **Auth:** `useAuth` (Context) — `onAuthStateChange` + `get_my_role` RPC con `lastGoodRoleRef`.
- **UI locale:** `useState` / `useReducer`; workout flow usa `localStorage` via `safeStorage`.
- **Realtime:** canali Postgres Changes su `messages`, `notifications`, `pt_atleta_connections`.
- **Niente Redux, Zustand, Jotai.**

---

## 8. API E DATA LAYER

### `src/lib/api/`

| File | Operazioni principali |
|---|---|
| `connections.ts` | request/accept/reject/terminate connection |
| `discovery.ts` | searchPTs, filtro Haversine client-side |
| `messages.ts` | sendMessage, markAsRead, subscribeToChat |
| `programs.ts` | CRUD programmi, assegnazione |
| `workouts.ts` | assignWorkout (copia template), completeWorkout, saveLog |

### Edge Functions (`supabase/functions/`)

`create-user`, `delete-user`, `admin-audit`, `import-workout-schema`, `seed-platform-data`, `seed-test-users`, `send-push-notification`

---

## 9. LOGICA DI BUSINESS

### Matrice accesso ruoli

```
admin  → dashboard_admin only
pt     → dashboard_pt + app_pt + profilo pubblico
atleta → app_atleta + sito pubblico
```

### Connessione PT–Atleta (3 step)

1. **Richiesta** — una delle parti (`status='pending'`)
2. **Accetta/Rifiuta** — controparte aggiorna status
3. **Attivazione** — `status='active'` (può coesistere con altri PT attivi); se nessun primary, diventa primary; `atleta_profiles.status='collegato'`, notifica

### Chat 1:1 prima della connessione

- L'atleta può messaggiare un Professionista attivo anche senza connessione (`can_chat_with`: active/pending **oppure** inquiry atleta→PT)
- "Richiedi connessione" resta un'azione separata: la chat di domanda non crea una connessione
- Workout, progress e recensioni restano legati a `are_connected` (solo `active`)

### Assegnazione e completamento workout

- Assegnare template **copia** blocchi/esercizi in `workout_blocks` / `workout_exercises` (snapshot immutabile)
- Atleta logga set via `SetTracker` → `workout_logs`
- Su `completato`: badge, decremento sessioni pacchetto, eligibilità recensione
- PT può loggare per conto atleta via `pt_save_workout_log` RPC

### Protocolli (`src/lib/protocols/`)

`standard`, `emom`, `amrap`, `superset`, `hiit`/`tabata` — tempo cadence: 4 cifre `Eccentric-Pause-Concentric-Pause` (es. `3010`)

### Gamification, recensioni, abbonamenti, coupon, eventi

- 13 badge attivi; cheers con limite giornaliero; PT può assegnare badge manualmente
- Recensione dopo ≥1 workout completato con quel PT
- Pacchetti PT con decremento sessioni automatico
- Coupon via `?ref=<pt_slug>&coupon=<code>` in signup
- Eventi geolocalizzati con filtro distanza Haversine; booking slot 1h, cancellazione 24h

---

## 10. VARIABILI AMBIENTE

Frontend (`.env`, versionato, punta a `kxgaqnksylntokyrpaxp`):

- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (chiave anon pubblica), `VITE_SUPABASE_PROJECT_ID`

Secrets Edge Functions (sul progetto `kxgaqnksylntokyrpaxp`): `SUPABASE_*`, `KIMI_API_KEY` / `RESEND_API_KEY`.

---

## 11. ISSUE NOTE E FEATURE PENDING

### Completato

- Fix redirect loop auth, fix chiamate ripetute `get_my_role`
- Fix upload esercizi, fix RLS medio
- Overhaul shell/routing PT PWA
- Test `usePTSurface` (32 passing)

### Pending piattaforma

- Stripe pagamenti reali (struttura billing PT a fasce pronta; Checkout/webhook da collegare)
- Email transazionali: Resend su `livelapp.it` (hook Auth `auth-send-email` + welcome PT/atleta; non usare il mailer built-in)
- Trigger push automatici (solo fan-out manuale)
- Test E2E Playwright su flussi critici

---

## 12. TASK APERTI (Todoist — label: Mancanti + Livel up)

### Archivio esercizi — Lorenzo
Filtri muscoli/attrezzatura, import CSV bulk, versionamento con storico, tag PT personalizzati

### Scheda — Lorenzo
Editor drag-and-drop blocchi, duplica blocco, note PT in esecuzione, anteprima protocollo pre-assegnazione

### Programmi — Lorenzo
Multi-settimana con progressione auto, template riusabili, calendario visuale assegnazioni

### Atleti — Paolo
Filtri stato/abbonamento/ultima attività, export CSV, lista compatta mobile, note private con tag

### Corsi — Paolo
Player video + tracking, quiz fine sezione, certificato, sezione "I miei corsi" atleta

### Lato atleta
Storico allenamenti con grafici volume, feed sociale squadra, wishlist esercizi, diario alimentare base

### Messaggistica (5 fasi)
1. Chat 1:1 stabile + typing + delivery receipts
2. Allegati (immagini, video, audio)
3. Gruppi squadra PT + atleti
4. Broadcast PT → tutti atleti
5. Reazioni emoji, reply, pin

### Profili, discipline sportive, collaboratori PT
Testimonianze video PT, highlights atleta, badge verificato; catalogo discipline multi-sport; inviti staff con permessi granulari

---

## 13. DESIGN SYSTEM

- **Brand:** Livelapp — monogramma "LA" rosso+bianco su nero
- **PWA atleta:** dark theme + accent lime `#D4FF00`
- **Dashboard PT web:** teal `#0d4f4f`
- **Admin:** default shadcn/ui
- **Token CSS:** `--app-*` (atleta), `--pt-*` (PT), `--admin-*` (admin) in `src/index.css`
- **Tailwind:** classi semantiche (`bg-app-background`, `border-pt-primary`)

### Mai fare

- Colori raw (`bg-white`, `text-black`, `bg-[#...]`) — bypassa theming
- Mescolare token `app-*` e `pt-*` sulla stessa superficie

---

## 14. REGOLE CRITICHE PER ASSISTENTI AI

1. **`src/integrations/supabase/types.ts`** — tipi generati da Supabase: non rigenerare a mano salvo necessità; **`client.ts`** può essere aggiornato per auth/storage se serve (non è più sovrascritto da tool esterni).
2. **`.env`** punta solo a `kxgaqnksylntokyrpaxp`: non rimettere il vecchio progetto.
3. **`supabase/config.toml`:** `project_id = "kxgaqnksylntokyrpaxp"`; non cambiarlo.
4. **Stati DB in inglese** — localizza solo in UI.
5. **Ruoli solo in `user_roles`** + RPC `has_role()` — mai su `profiles`.
6. **Storage:** path `${user.id}/` per RLS.
7. **Dopo modifiche workout** (`GuidedWorkoutFlow`, `SetTracker`, player protocolli, `workout_logs`, history PT): checklist qualità — anteprima prossimo esercizio, note atleta + badge, PT-on-behalf con `athleteUserId`, history ko/delta corretti.
8. **RLS-first:** ogni nuova tabella `public.*` → GRANT + ENABLE RLS + almeno una policy.
9. **Multi-PT** — un atleta può avere **più PT attivi** in parallelo (illimitati). Coach primario (`is_primary`) scelto dall'atleta. Non reintrodurre `enforce_single_pt_connection`. Disdetta: storico workout/corsi resta in sola lettura. Progress/foto visibili a tutti i PT collegati (`are_connected`).
10. **Terminologia:** "Attività", "Calisthenics", "Professionista".
11. **Routing:** Admin `/admin`, PT web `/pt`, PT PWA `/pt/app`, Atleta `/app` — non mescolare.
12. **PT mobile:** `usePTSurface` redirect → `/pt/app/*`; override `?view=web`.
13. **Migration:** salva il file in `supabase/migrations/*.sql` **e applicala direttamente su `kxgaqnksylntokyrpaxp`** (MCP / CLI). Nessuno la applica in automatico al push.
14. **Edge Functions:** `verify_jwt = true` di default; `service_role` solo server-side.
15. **Deploy:** frontend su **Cloudflare Pages** (es. `livelup.pages.dev`); backend sempre **Supabase** `kxgaqnksylntokyrpaxp`. In Supabase Dashboard → Authentication → URL configuration imposta **Site URL** e redirect verso l’origin Pages (e il dominio custom se presente).

---

## 15. CHANGELOG CONTESTO

Aggiorna questa sezione quando fai modifiche significative al progetto (nuove feature, refactor architetturali, nuove regole):

| Data | Modifica |
|---|---|
| 2026-06-22 | Creazione `CLAUDE.md` — contesto iniziale allineato a `CURSOR.md` |
| 2026-07-18 | Fix tab "Membri" gruppo vuoto: `getGroupMembers` non usa più embed PostgREST `profiles:user_id(...)` (nessun FK diretto group_members↔profiles) ma fetch separata + merge; nuove policy RLS su `profiles` per visibilità membri gruppo; UI mostra errore/retry invece di lista vuota silenziosa |
| 2026-07-18 | Aggiunta CTA "Invita un atleta" su `PTAppHome` e `AtletaAppHome` (link condivisibile verso `/install`, con `?ref=<ptUserId>` propagato fino al signup per collegare automaticamente il nuovo atleta al PT); nuovi `src/lib/inviteLink.ts` e `src/components/shared/InviteAtletaCTA.tsx` |
| 2026-07-18 | **Chat PT: invio multiplo, gruppi atleti, allegati media.** Migration `20260718170000_pt_chat_groups_and_attachments.sql` (nuove tabelle `pt_chat_groups`/`pt_chat_group_members`/`pt_chat_group_reads`; `messages.chat_id` ora nullable + nuova `messages.chat_group_id` con CHECK di esclusività; trigger `update_chat_last_message`/`create_message_notification` estesi; bucket storage privato `chat-attachments` con limiti 5MB immagini / 25MB video). Nuove API `src/lib/api/chatGroups.ts` e `src/lib/api/chatAttachments.ts` (queste ultime usano un cast `as any` sulle nuove tabelle finché `types.ts` non viene rigenerato da Supabase — non è un errore, è voluto). `ChatMessages.tsx` ora supporta allegati in tutte le chat (1:1 e gruppo, PT e atleta). `PTAppChatPage` ha modalità "Seleziona" per broadcast multi-atleta e tab "Gruppi" con creazione gruppo (`CreateChatGroupDialog`). Nuove pagine `PTAppChatGroupDetailPage` / `AtletaChatGroupDetailPage` e route `/pt/app/chat/group/:groupId` / `/app/chat/group/:groupId`. |
| 2026-08-25 | **Email solo Resend.** Mittente `noreply@livelapp.it`; hook Auth `auth-send-email` + SMTP Resend per il resto; niente mailer built-in. |
| 2026-08-25 | **Billing PT a fasce atleti.** Migration `20260825160000_pt_platform_billing_tiers.sql`: Starter 0-5 gratis, Growth 6-20 19,90, Pro 21-50 49,90, Unlimited 51+ 99,90. Storico, report admin, grazia 7 giorni, blocco nuovi atleti. Stripe IDs vuoti. |
| 2026-09-19 | **"N volte in totale"** non clona più N workout: una riga `workouts` con `repeat_target` / `repeat_done`. Ogni sessione incrementa il contatore, azzera i log e resta `in_corso` fino all'ultima. |
| 2026-09-19 | **Close-at-N senza cache API.** `completeWorkout` scrive `status` da marker persistenti in `description` / `notes_atleta` (`<!--livelapp-repeat:N-->`, `<!--livelapp-repeat-done:K-->`). Dopo l'ultima sessione la scheda va solo nello storico: niente seconda «da fare». |
| 2026-09-19 | **Più schede nello stesso giorno.** Assegnazione scheda/programma/assistente non salta più le date già occupate: si possono mettere più allenamenti lo stesso giorno. |
| 2026-09-19 | **Timer recupero/sessione a orologio di sistema.** Con schermo bloccato o PWA in background il countdown non si ferma: al resume recupera i secondi passati (`useDeadlineCountdown`). |
| 2026-09-19 | **Durata min|sec negli editor PT.** Campo riusabile `DurationUnitInput`: si inserisce in minuti o secondi, storage canonico in secondi (`duration_seconds`, `round_duration`, `exercise_duration_seconds`, set timed). In minuti i secondi residui scattano al minuto più vicino. Player atleta invariati. |
| 2026-09-19 | **Notifiche PT come in app.** Campanella + inbox su `/pt/app/notifications` (stesso hook `useNotifications`); realtime anche sulla dashboard web `/pt`; tap apre la route corretta per web/PWA. |
| 2026-09-19 | **Chat senza connessione.** L'atleta può scrivere a un Professionista per fargli domande senza essere collegato; "Richiedi connessione" resta separato. `can_chat_with` + liste chat PT/atleta includono i thread inquiry. |
| 2026-10-12 | **Chat 1:1: Letto/Inviato + "sta scrivendo".** `ChatMessages` mostra lo stato `is_read` già in DB; `subscribeToMessages` ascolta anche UPDATE. Typing via broadcast realtime (`subscribeToChatTyping` / `useChatTyping`) su PWA atleta/PT e dashboard web `/pt`. Nessuna migration. |
| 2026-10-12 | **Chat: reply, pin, reazioni.** Migration `20261012120000_chat_reply_pin_reactions.sql`: `messages.reply_to_id` / `is_pinned`, tabella `message_reactions` (GRANT+RLS), RPC `set_message_pinned`. Tap sul messaggio per Rispondi / Fissa / emoji su PWA e dashboard web `/pt`. |
| 2026-10-15 | **App Android (Capacitor 8).** Pacchetto `it.livelapp.app`, nome LivelAPP, progetto nativo in `android/` (sito compilato versionato). Nell'app: si parte da `/auth`, sito pubblico e admin fuori, PT sempre su `/pt/app`, niente service worker né web push, link condivisi su `publicAppOrigin()`. Barre di sistema con `--sat`/`--sab` (`src/index.css`), `BarraDiStato`/`SchermoPieno`; tabelle Esercizi, Coupon e Pagamenti adattate al telefono. Regole e procedura in `docs/ANDROID.md`. |
| 2026-10-23 | **Feedback PT (suggerimenti e modifiche).** Riuso `support_tickets` / `ticket_messages` con categorie `pt_*`, flag `needs_admin_reply`, allegati bucket `feedback-attachments`, notifica al PT su risposta admin, counter `pt_feedback_pending_replies` in `get_admin_stats`. UI: `/pt/app/feedback` (PWA) e `/pt/feedback` (web), admin sidebar **Suggerimenti PT** (`/admin/pt-feedback`). Migration `20261023140000_pt_feedback_tickets.sql`. |
| 2026-09-30 | **Backend unico Supabase.** Database `kxgaqnksylntokyrpaxp`: `.env` punta lì; migration applicate direttamente sul progetto (CLI / dashboard / MCP). |
| 2026-11-06 | **Frontend su Cloudflare Pages** (`https://livelup.pages.dev`). Rimosso `lovable-tagger`; auth Supabase usa `localStorage` nativo; routing SPA lasciato al comportamento predefinito Pages (nessun `404.html` in root, niente `_redirects`); documentazione aggiornata. |
| 2026-11-06 | **Cloudflare Pages CI:** `.nvmrc` (Node 20); `npm run build` usa heap **4 GiB** (`--max-old-space-size=4096`): l’ambiente Pages ha ~8 GiB RAM **totali**; 8 GiB solo per l’heap Node poteva far terminare il build. **Vite** + toolchain build spostati in **`dependencies`** per `npm install --omit=dev`. **`bun.lock`** rigenerato e allineato a `package.json` (rimosso `bun.lockb` ridondante) così build Bun/npm non vanno in errore su lockfile obsoleto. |
| 2026-11-06 | **Admin support/feedback:** RPC `admin_list_support_tickets_with_profiles()` (solo `is_admin`, `SECURITY DEFINER`) + `AdminSupportPage` legge ticket e profili in una chiamata, così la lista non dipende da una seconda `.select` su `profiles` che può restare vuota con policy aggregate restrittive. Migration `20261106180000_admin_list_support_tickets_with_profiles.sql`. |
| 2026-11-06 | **CI Auth redirects:** script `scripts/sync-supabase-auth-redirects.mjs` + modello workflow in `docs/github-workflows/sync-supabase-auth-redirects.yml` (copia in `.github/workflows/`); merge `https://livelup.pages.dev/**` e `https://*.livelup.pages.dev/**` in Supabase `uri_allow_list` via Management API; secret **`SUPABASE_ACCESS_TOKEN`**. Vedi `docs/DEPLOY-CLOUDFLARE.md`. |
| 2026-11-06 | **Fork → upstream:** modello `docs/github-workflows/sync-fork-with-upstream.yml` (merge `upstream/main` nel fork, solo se `repository.fork`); cron giornaliero + `workflow_dispatch`. Istruzioni in `README.md` — richiede "Read and write" per Actions sul fork. |
| 2026-11-06 | **Timer allenamento:** avvisi a 5s, 3s, 1s prima della fine su recuperi e timer protocollo (Vibration API + beep Web Audio); `resumeTimerAudioContext` su azioni utente per iOS. `useTimerEndWarnings` + `timerEndSignals.ts`. |
| 2026-11-20 | **Avvisi timer continui.** Impulsi ripetuti negli ultimi N secondi (default 5), intensità Forte di default. Preferenze su dispositivo in Profilo atleta e Impostazioni: suono, vibrazione, intensità, finestra, prova. |
| 2026-11-06 | **Editor protocolli PT (mobile):** salvataggio `protocol_params` con cache ottimistica + debounce (niente refetch React Query a ogni tasto); griglia parametri 1 colonna su viewport strette; input numerici touch target ≥44px (`TouchIntegerInput` compact, `DurationUnitInput`, select `Trigger`). **Hotfix:** `patchProtocolParamsInCache` dichiarato prima di `useMutation`/`scheduleProtocolParamSave` (evita `ReferenceError` e schermo nero aprendo dettaglio scheda). |
| 2026-11-06 | **Ricerca e liste (performance):** PT discovery pubblica e in-app — `profiles` in un solo `.in('user_id')` invece di N query; ricerca testuale anche su città e bio. Corsi atleta — lista `listPublishedCoursesForAthlete` senza embed di tutti gli esercizi degli step (solo tipo/durata step; durata card da `duration_minutes` o stima leggera); campo cerca in `AtletaCoursesPage`. Archivio esercizi PT — con query ≥2 caratteri filtro `ilike` lato server (debounce). Picker routine — debounce su ricerca. Scheda PT — archivio limitato a 1500 righe + ricerca server nel picker (`ExerciseArchivePickerPanel`); nomi cataloghi con fetch `.in(id)` solo per id mancanti. Hook condiviso `useDebouncedValue`. |
| 2026-09-30 | **Trigger registrazione ripristinato.** Con l'import del DB (agosto) era sparito `on_auth_user_created` su `auth.users`: le nuove registrazioni restavano senza `user_roles`/`profiles`/`pt_profiles`/`atleta_profiles`. Migration `20260930230000_restore_auth_user_triggers.sql` ricrea il trigger → `handle_new_user_role()` (unico trigger mai definito su `auth.users`) + backfill idempotente. Dopo un import/restore del DB verificare sempre `pg_trigger` su `auth.users`. |
| 2026-10-23 | **Modulo nutrizione (MVP).** Migration `20261023160000_livelapp_nutrition_module.sql`: template macro di sistema, `food_templates`, piani PT→atleta (un piano attivo globale per atleta, RPC `activate_nutrition_plan`), diario atleta. UI: PT drawer/sidebar **Nutrizione**; atleta da profilo → `/app/nutrition`. Stub `FoodLookupProvider` per API barcode futura. |
| 2026-10-23 | **Nutrizione fase 2.** Migration `20261023170000_nutrition_recipes_pt_templates.sql`: modelli piano PT (`nutrition_pt_plan_templates`), ricette piattaforma (`nutrition_template_recipes` + seed), target per pasto (`nutrition_plan_meal_targets`). UI: modelli/ricette/monitor diario PT; tab Ricette atleta; lookup alimenti con `VITE_NUTRITION_FOOD_API_URL` opzionale. |
| 2026-10-23 | **Nutrizione fase 3.** `20261023180000_*` alimenti PT + `recipe_id` diario; bulk ricette `20261023180001_*`; aggiunta ricetta al diario; ricerca ricette; Edge `nutrition-food-proxy`; script import Cibarius JSON. Doc `docs/NUTRITION.md`. |
| 2026-10-23 | **Nutrizione dispensa + catalogo ricette JSON.** `nutrition_pantry_items` (tab Dispensa atleta; lettura PT nel monitor diario). Niente ristorante. |
| 2026-10-23 | **Ricette Cibarius (480).** `scripts/seed/cibarius/cibarius-ricette.json` → catalogo + migration `20261023210001`; colonne `diet_plan` / `prep_time_min` (`20261023220000`). Filtro piano in UI ricette. |
| 2026-10-27 | **Impalcatura push native (FCM + APNs).** Progetto Firebase `livelapp-db2ed` (Analytics spento) con app Android e iOS `it.livelapp.app`; `android/app/google-services.json`, `@capacitor/push-notifications` (Android in `android/capacitor-libs/`, iOS in `ios/capacitor-libs/` via `scripts/vendor-capacitor-ios.mjs`), FCM spento all'avvio, icona `ic_stat_livelapp`; iOS con `App.entitlements` (aps-environment) e AppDelegate che passa il token. Chiave APNs dedicata `S7AK3ZLGM9` (LivelAPP APNs) caricata su Firebase, capability Push sull'App ID. `registraPushNativa()` in `src/lib/native-push.ts` non la chiama ancora nessuno: passi per accenderle in `docs/PUSH.md`. |
| 2026-11-20 | **Conferma email / creazione atleta.** Link auth verso `https://livelapp.iaconnect.it` (non `livelapp.it`); `verifyOtp` con fallback `signup`/`email`; niente `confirmed=1` prima del verify; UI resend e errori in italiano. |
| 2026-11-20 | **Tetto PT temporaneo 100 atleti.** Piano Starter `max_athletes=100`; fallback `can_pt_accept_athletes` allineato. Collaborazioni: togli collaboratore (ripresa massiva), togli singolo atleta ceduto, restituisci ricevuto, tutti con `AlertDialog`. RPC `recall_athletes_from_collaborator` / `return_received_athlete`; ripristinato `_terminate_pt_atleta_connection`. |
| 2026-11-26 | **Server MCP per PT (sola lettura).** Edge Function `mcp` (`supabase/functions/mcp/`, `verify_jwt=false`, token verificato nella funzione) su `https://kxgaqnksylntokyrpaxp.supabase.co/functions/v1/mcp`, trasporto Streamable HTTP stateless. Login via **OAuth 2.1 Server di Supabase Auth**; pagina consenso `/oauth/consent` (`OAuthConsentPage`, ritorno dopo login via `?next=` validato in `src/lib/oauthConsent.ts`). Query con il token dell'utente → valgono le RLS; solo ruolo `pt`. Tool: `elenca_atleti`, `scheda_atleta`, `allenamenti_atleta`, `dettaglio_allenamento`, `progressi_atleta`, `agenda`, `statistiche_pt`. Dashboard: Authentication → OAuth Server abilitato, Authorization Path `/oauth/consent`, registrazione dinamica client attiva. |
| 2026-11-26 | **Import massivo schede da Excel (PT).** Bottone "Importa da Excel" in `PTWorkoutsPage` → `SchedeImportDialog`. Tracciato v2 a foglio unico `public/tracciato-import-schede-livelapp.xlsx` + `public/esempio-import-schede-livelapp.xlsx` (generati da `docs/import/genera_tracciato.py`): foglio Schede (una riga per esercizio, celle vuote = riga sopra, 12/10/8 per serie diverse, recuperi 1'30), facoltativi Dettagli schede, Programmi, Assegnazioni; collegamenti per titolo. Validazione pura in `src/lib/import/schedeImport.ts` (errori per foglio/riga/campo, niente salvataggio se c'è un errore); salvataggio in `schedeImportSave.ts` con la sessione PT (RLS) e annullamento best-effort. Blocco SET → una riga `template_exercises` per esercizio con `sets_data`; altri protocolli → una riga protocollo con esercizi annidati in `protocol_params` (stessa forma dell'editor, via `normalize*`). Riscaldamento/defaticamento = schede con `template_role` collegate. Programmi importati in modalità `day_by_day` (assegnazione solo con inizio di lunedì). Se cambiano protocolli o campi, aggiorna generatore + validatore insieme. |
| 2026-11-28 | **Dismesso `livelapp.iaconnect.it` (Lovable).** Unico dominio: `https://livelup.pages.dev`. Supabase Auth: Site URL e redirect solo su livelup.pages.dev; secret Edge `SITE_URL` aggiornato; default `APP_ORIGIN`/`SITE_URL` nelle funzioni e lista redirect dello script allineati. Il consenso OAuth MCP (`/oauth/consent`) ora si apre su Pages. |
| 2026-11-29 | **MCP: scrittura del catalogo (opt-in).** Nuovi tool in `supabase/functions/mcp/catalogTools.ts`: lettura `cerca_esercizi`, `elenca_schede`, `dettaglio_scheda`, `elenca_programmi`; scrittura `crea_esercizio`, `modifica_esercizio`, `elimina_esercizio`, `crea_scheda`, `modifica_scheda`, `crea_programma` (solo serie standard, nessun atleta toccato). Scrittura attiva solo con `pt_profiles.mcp_write_enabled` (switch in Impostazioni PT → Visibilità), ogni scrittura in `audit_logs` (`mcp.*`). Regole pure in `catalog.ts` (liste categorie allineate a `exerciseArchiveCategories.ts` da un test). Dettagli: `docs/MCP.md`. |
| 2026-11-29 | **MCP: assegnazioni e atleti.** `supabase/functions/mcp/athleteTools.ts`: `assegna_scheda`, `assegna_programma`, `modifica_allenamento_assegnato`, `annulla_assegnazione`, `elenca_categorie_atleta`, `crea_atleta`, `invita_atleta`, `aggiorna_atleta`, `aggiungi_nota_atleta` (stesso opt-in e registro del catalogo). **Non duplicano la logica:** usano `src/lib/api` (workouts, templateLoader, programs, ptAthletes, connections, athleteCategories) impacchettato da `scripts/build-mcp-app.mjs` in `app.gen.js` (generato, git-ignored), con il client Supabase iniettato per richiesta (`appEntry.ts`, `appClient.js`). **Deploy solo con `npm run deploy:mcp`.** Quei file di `src/lib/api` e le loro dipendenze devono restare senza import di React/UI e senza API del browser a livello di modulo. |
| 2026-11-29 | **MCP: gestione completa del PT.** 62 strumenti. Protocolli nelle schede (`crea_scheda` con blocchi EMOM/AMRAP/Superset…, parametri da `buildProtocolParams` di `schedeImport.ts`); `sposta_allenamento`, `registra_serie` (RPC `pt_save_workout_log`), `completa_allenamento`; richieste, termine collegamento, cessioni e collaboratori (`athleteTools.ts`); messaggi 1:1 (`messageTools.ts`); eventi, appuntamenti, coupon, pacchetti, abbonamenti, lettura pagamenti (`businessTools.ts`); nutrizione e corsi (`contentTools.ts`). **Nessuno strumento muove denaro.** `businessTools.ts` replica regole che nel sito stanno nei componenti (`PTCouponsPage`, `PTPackagesManager`, `CreateSubscriptionDialog`, `NewAppointmentDialog`): se cambiano lì, allineare. `ctx.app` = `makeApp(db)` creato una volta per richiesta in `index.ts`. |

---

_Ultimo aggiornamento: 2026-11-26_

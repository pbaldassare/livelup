import json, sys
from datetime import datetime
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment
from openpyxl.utils import get_column_letter

catalog_path, out_path = sys.argv[1], sys.argv[2]
catalog = json.load(open(catalog_path, encoding="utf-8"))

F = "Arial"
H_REQ = PatternFill("solid", fgColor="1F3A5F")
H_OPT = PatternFill("solid", fgColor="5B7DA8")
EX = PatternFill("solid", fgColor="EEF3F9")
thin = Side(style="thin", color="C9D3E0")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)

wb = Workbook()

# ---------------------------------------------------------------- valori ammessi
PROTOCOLLI = [
    ("SET", "Set standard", "Serie x ripetizioni (o secondi) fisse, recupero tra le serie"),
    ("TOP_SET_BACKOFF", "Top Set + Back Off", "Serie pesante + serie di scarico a carico ridotto in %"),
    ("RAMPING", "Ramping", "Carico crescente serie dopo serie fino al massimale del giorno"),
    ("EMOM", "EMOM", "Ogni minuto (o round) si eseguono le reps, il resto è recupero"),
    ("AMRAP", "AMRAP", "Più round possibili in un tempo dato"),
    ("SUPERSET", "Superset", "Due o più esercizi in sequenza, poi recupero"),
    ("LADDER", "Ladder", "Scala di ripetizioni (es. 1,2,3,4)"),
    ("DEAD_LADDER", "Dead Ladder", "Scala crescente da reps iniziali fino a cedimento/stop"),
    ("TABATA", "Tabata", "Lavoro/pausa a tempo per N round (default 20s/10s x 8)"),
    ("HIIT", "HIIT", "Circuito a tempo lavoro/pausa per N round"),
    ("RXT", "RxT", "Round x Tempo: N round il più veloce possibile"),
    ("RUNNING_TOTAL", "Running Total", "Totale reps da completare spezzando come vuoi"),
]
FASI = ["riscaldamento", "principale", "defaticamento"]
LIVELLI = ["principiante", "intermedio", "avanzato", "agonista", "nessuno"]
TIPI_SCHEDA = ["libera", "propedeutica"]
RUOLI = ["principale", "riscaldamento", "defaticamento"]
TIPI_CARICO = ["kg", "corpo libero", "elastico", "altro"]
SI_NO = ["si", "no"]

# Block parameter columns and which protocols use them (R = obbligatorio, O = opzionale)
BLOCK_PARAMS = [
    # key, label/descrizione, unità, {protocollo: R/O}
    ("serie", "Serie del blocco (scale o superset completi)", "numero", {"SUPERSET": "R", "LADDER": "R", "DEAD_LADDER": "R"}),
    ("reps", "Ripetizioni per serie", "numero", {"RAMPING": "R", "AMRAP": "O"}),
    ("recupero_sec", "Recupero tra le serie", "secondi", {"RAMPING": "R"}),
    ("durata_min", "Durata totale del blocco", "minuti", {"AMRAP": "R", "EMOM": "O"}),
    ("round", "Numero di round", "numero", {"EMOM": "R", "TABATA": "R", "HIIT": "R", "RXT": "R"}),
    ("durata_round_sec", "Durata di ogni round EMOM (60 = ogni minuto)", "secondi", {"EMOM": "R"}),
    ("lavoro_sec", "Secondi di lavoro per esercizio", "secondi", {"TABATA": "R", "HIIT": "R"}),
    ("recupero_tra_esercizi_sec", "Pausa tra un esercizio e il successivo (Superset: A → B)", "secondi", {"TABATA": "R", "HIIT": "R", "SUPERSET": "O"}),
    ("recupero_tra_round_sec", "Pausa tra round (Superset: tra un superset e l'altro)", "secondi", {"TABATA": "R", "HIIT": "R", "SUPERSET": "R"}),
    ("top_serie", "Serie Top Set", "numero", {"TOP_SET_BACKOFF": "R"}),
    ("top_reps", "Ripetizioni Top Set", "numero", {"TOP_SET_BACKOFF": "R"}),
    ("top_recupero_sec", "Recupero dopo il Top Set", "secondi", {"TOP_SET_BACKOFF": "R"}),
    ("top_carico_kg", "Carico Top Set", "kg", {"TOP_SET_BACKOFF": "O"}),
    ("backoff_serie", "Serie Back Off (vuoto = nessun back off)", "numero", {"TOP_SET_BACKOFF": "O"}),
    ("backoff_reps", "Ripetizioni Back Off", "numero", {"TOP_SET_BACKOFF": "O"}),
    ("backoff_perc", "Riduzione carico Back Off", "% (1-90)", {"TOP_SET_BACKOFF": "O"}),
    ("scala_reps", "Scalini della ladder separati da virgola, es. 1,2,3,4", "lista", {"LADDER": "R"}),
    ("reps_iniziali", "Reps del primo scalino", "numero", {"DEAD_LADDER": "R"}),
    ("recupero_scalini_sec", "Pausa tra scalini", "secondi", {"LADDER": "O", "DEAD_LADDER": "O"}),
    ("recupero_serie_sec", "Pausa tra serie (scale complete)", "secondi", {"LADDER": "O", "DEAD_LADDER": "O"}),
    ("target_reps", "Totale ripetizioni da completare", "numero", {"RUNNING_TOTAL": "R"}),
    ("pausa_max_sec", "Pausa massima consigliata tra round", "secondi", {"RXT": "O"}),
]

# ---------------------------------------------------------------- sheet specs
# (header, required, width, description, valori, colonna DB)
SCHEDE = [
    ("codice_scheda", True, 14, "Codice univoco nel file, scelto da te. Collega Blocchi, Esercizi, Serie, Programmi e Assegnazioni.", "testo, es. FB-A", "— (solo import)"),
    ("titolo", True, 28, "Nome della scheda come lo vede l'atleta. Non deve già esistere tra le tue schede.", "testo", "workout_templates.title"),
    ("descrizione", False, 40, "Descrizione o obiettivo della scheda.", "testo", "workout_templates.description"),
    ("categoria", False, 16, "Categoria libera (es. Forza, Full Body, Cardio).", "testo", "workout_templates.category"),
    ("livello", False, 14, "Livello consigliato.", "lista Livelli", "workout_templates.difficulty_level"),
    ("durata_stimata_min", False, 12, "Durata stimata in minuti.", "numero", "workout_templates.estimated_duration"),
    ("gruppi_muscolari", False, 26, "Separati da virgola.", "testo, es. Schiena, Core", "workout_templates.muscle_groups"),
    ("tag", False, 20, "Separati da virgola.", "testo", "workout_templates.tags"),
    ("tipo_scheda", False, 14, "libera = scheda normale; propedeutica = scheda di avvicinamento a un'abilità.", "lista Tipi scheda (default libera)", "workout_templates.template_kind"),
    ("ruolo", False, 14, "principale = scheda di allenamento; riscaldamento/defaticamento = routine riutilizzabile da collegare alle schede principali.", "lista Ruoli (default principale)", "workout_templates.template_role"),
    ("scheda_riscaldamento", False, 16, "Solo schede principali: codice di una scheda del file con ruolo riscaldamento, da eseguire prima.", "codice_scheda", "workout_templates.warmup_template_id"),
    ("scheda_defaticamento", False, 16, "Solo schede principali: codice di una scheda del file con ruolo defaticamento, da eseguire dopo.", "codice_scheda", "workout_templates.cooldown_template_id"),
]
BLOCCHI_BASE = [
    ("codice_scheda", True, 14, "Scheda a cui appartiene il blocco.", "da foglio Schede", "template_exercises.template_id"),
    ("n_blocco", True, 9, "Ordine del blocco nella scheda: 1, 2, 3…", "numero intero", "template_exercises.order_index"),
    ("nome_blocco", False, 22, "Nome del protocollo mostrato in scheda (es. Finisher). Default: nome del protocollo. Ignorato per SET.", "testo", "template_exercises.protocol_name"),
    ("protocollo", True, 18, "SET = esercizi singoli, ognuno con le sue serie. Ogni altro protocollo diventa un unico elemento della scheda che contiene i suoi esercizi. Vedi 'Valori ammessi'.", "lista Protocolli", "template_exercises.protocol_type"),
]
BLOCCHI = BLOCCHI_BASE + [
    (k, False, 13, f"{d} ({u}). Usato da: " + ", ".join(f"{p}{' (obbl.)' if r == 'R' else ''}" for p, r in m.items()), u, "template_exercises.protocol_params")
    for k, d, u, m in BLOCK_PARAMS
] + [("note_blocco", False, 30, "Indicazioni per l'atleta sul blocco (SET: aggiunte alle note del primo esercizio).", "testo", "template_exercises.notes")]
ESERCIZI = [
    ("codice_scheda", True, 14, "Scheda dell'esercizio.", "da foglio Schede", "template_exercises.template_id"),
    ("n_blocco", True, 9, "Blocco dell'esercizio (deve esistere nel foglio Blocchi).", "numero intero", "—"),
    ("ordine", True, 8, "Ordine dentro il blocco: 1, 2, 3… (nel Superset 1 = A, 2 = B…).", "numero intero", "order_index / posizione nel protocollo"),
    ("esercizio", True, 36, "Nome esatto (maiuscole indifferenti) dal tuo archivio o dal 'Catalogo esercizi'. Se non esiste, l'import lo segnala come errore.", "testo / lista Catalogo", "exercise_id"),
    ("serie", False, 8, "Serie, solo per blocchi SET (obbligatoria se non usi il foglio Serie). Negli altri protocolli le serie sono nel blocco.", "numero", "template_exercises.sets"),
    ("reps", False, 8, "Ripetizioni (o minimo del range).", "numero", "reps_min / reps"),
    ("reps_max", False, 9, "Solo SET: massimo del range (es. 8-10 → reps 8, reps_max 10). Vuoto = reps fisse.", "numero", "template_exercises.reps_max"),
    ("durata_sec", False, 10, "Secondi di tenuta/lavoro, in alternativa alle reps.", "secondi", "prescribed_duration_seconds / duration_seconds"),
    ("carico_kg", False, 10, "Carico in kg.", "numero (decimali ammessi)", "weight"),
    ("tipo_carico", False, 12, "kg, corpo libero, elastico, altro.", "lista Tipi carico (default: kg se c'è un carico, altrimenti corpo libero)", "load_mode"),
    ("dettaglio_carico", False, 16, "Colore elastico o descrizione se tipo_carico = elastico/altro.", "testo", "band_color / other_text"),
    ("recupero_sec", False, 11, "Solo SET: recupero dopo ogni serie (default 60).", "secondi", "template_exercises.rest_seconds"),
    ("tempo_esecuzione", False, 12, "Solo SET: TUT a 4 cifre Eccentrica-Pausa-Concentrica-Pausa, es. 3010 (X = esplosivo).", "testo, es. 3010", "template_exercises.tempo"),
    ("note", False, 34, "Note per l'atleta sull'esercizio.", "testo", "notes"),
]
SERIE = [
    ("codice_scheda", True, 14, "Scheda.", "da foglio Schede", "template_exercises.sets_data"),
    ("n_blocco", True, 9, "Blocco (deve essere di tipo SET).", "numero intero", "—"),
    ("ordine", True, 8, "Esercizio (stesso 'ordine' del foglio Esercizi).", "numero intero", "—"),
    ("n_serie", True, 8, "Numero della serie: 1, 2, 3… senza buchi. Sostituisce 'serie' del foglio Esercizi.", "numero intero", "sets_data[n-1]"),
    ("reps", False, 8, "Ripetizioni di questa serie (default: reps dell'esercizio).", "numero", "sets_data[].reps"),
    ("durata_sec", False, 10, "Secondi di questa serie (al posto delle reps).", "secondi", "sets_data[].duration_seconds"),
    ("carico_kg", False, 10, "Carico di questa serie (default: carico dell'esercizio).", "kg", "sets_data[].weight"),
    ("recupero_sec", False, 11, "Recupero dopo questa serie (default: recupero dell'esercizio).", "secondi", "sets_data[].rest_seconds"),
]
PROGRAMMI = [
    ("codice_programma", True, 16, "Codice univoco del programma nel file.", "testo, es. PROG-8W", "— (solo import)"),
    ("nome", True, 28, "Nome del programma.", "testo", "workout_programs.name"),
    ("descrizione", False, 36, "Descrizione.", "testo", "workout_programs.description"),
    ("settimane", True, 10, "Durata in settimane.", "numero", "workout_programs.duration_weeks"),
    ("allenamenti_settimana", False, 12, "Frequenza settimanale (default: calcolata dai giorni).", "numero", "workout_programs.frequency_per_week"),
    ("note", False, 30, "Note.", "testo", "workout_programs.notes"),
]
PROGRAMMA_GIORNI = [
    ("codice_programma", True, 16, "Programma.", "da foglio Programmi", "program_schedules.program_id"),
    ("settimana", True, 10, "Settimana del programma: 1, 2, 3… (non oltre 'settimane').", "numero intero", "program_schedules.day_offset"),
    ("giorno", True, 9, "Giorno della settimana: 1 = lunedì … 7 = domenica.", "1-7", "program_schedules.day_offset"),
    ("codice_scheda", True, 14, "Scheda principale da eseguire quel giorno.", "da foglio Schede", "program_schedules.template_id"),
]
ASSEGNAZIONI = [
    ("email_atleta", True, 30, "Email dell'atleta (deve essere un tuo atleta attivo su Livelapp).", "email", "atleta_user_id"),
    ("codice_scheda", False, 14, "Scheda principale da assegnare (oppure codice_programma).", "da foglio Schede", "workouts (copia della scheda)"),
    ("codice_programma", False, 16, "Programma da assegnare (oppure codice_scheda).", "da foglio Programmi", "program_assignments.program_id"),
    ("data", True, 12, "Scheda: data programmata. Programma: data di inizio, deve essere un lunedì (giorno 1).", "data GG/MM/AAAA", "workouts.scheduled_date / program_assignments.start_date"),
    ("scadenza", False, 12, "Solo scheda: entro quando completarla.", "data GG/MM/AAAA", "workouts.due_date"),
    ("note_pt", False, 30, "Solo scheda: nota per l'atleta.", "testo", "workouts.description"),
]

# ---------------------------------------------------------------- examples
EX_SCHEDE = [
    ["RISC-1", "Riscaldamento articolare", "Mobilità generale", "Warm-up", "principiante", 8, "Full Body", None, "libera", "riscaldamento", None, None],
    ["DEF-1", "Stretching finale", None, "Stretching", "principiante", 5, "Full Body", None, "libera", "defaticamento", None, None],
    ["FB-A", "Full Body A — Forza", "Seduta di forza a corpo libero, focus tirata e spinta", "Forza", "intermedio", 60, "Schiena, Petto, Core", "forza, calisthenics", "libera", "principale", "RISC-1", "DEF-1"],
    ["COND-1", "Condizionamento Tabata", "Finisher metabolico da 15 minuti", "Cardio", "principiante", 15, "Full Body", "cardio", "libera", "principale", None, None],
]
def blk(code, n, name, prot, note=None, **params):
    return [code, n, name, prot] + [params.get(k) for k, *_ in BLOCK_PARAMS] + [note]
EX_BLOCCHI = [
    blk("RISC-1", 1, None, "SET"),
    blk("DEF-1", 1, None, "SET"),
    blk("FB-A", 1, "Trazioni pesanti", "TOP_SET_BACKOFF", "Top set a RPE 8, poi back off pulito",
        top_serie=1, top_reps=5, top_recupero_sec=180, top_carico_kg=10, backoff_serie=3, backoff_reps=8, backoff_perc=20),
    blk("FB-A", 2, "Spinta", "SUPERSET", serie=4, recupero_tra_esercizi_sec=30, recupero_tra_round_sec=90),
    blk("FB-A", 3, "Core EMOM", "EMOM", round=10, durata_round_sec=60),
    blk("FB-A", 4, None, "SET"),
    blk("COND-1", 1, "Tabata", "TABATA", "Ritmo costante, non fermarti",
        round=8, lavoro_sec=20, recupero_tra_esercizi_sec=10, recupero_tra_round_sec=60),
]
EX_ESERCIZI = [
    ["RISC-1", 1, 1, "Warm-up · Jumping Jacks", 2, None, None, 45, None, "corpo libero", None, 15, None, None],
    ["RISC-1", 1, 2, "Warm-up · Cat Cow", 1, 10, None, None, None, "corpo libero", None, 30, None, "Lento, respira"],
    ["DEF-1", 1, 1, "Stretching · Cobra Stretch", 1, None, None, 60, None, "corpo libero", None, 0, None, None],
    ["FB-A", 1, 1, "Pull up", None, None, None, None, None, "kg", None, None, None, "Zavorra in cintura"],
    ["FB-A", 2, 1, "Dip · Bar Dips", None, 8, None, None, None, "corpo libero", None, None, None, None],
    ["FB-A", 2, 2, "Push Up · Diamond", None, 12, None, None, None, "corpo libero", None, None, None, "Gomiti stretti"],
    ["FB-A", 3, 1, "Core · Hollow Position", None, None, None, 20, None, "corpo libero", None, None, None, None],
    ["FB-A", 3, 2, "Core · V Ups", None, 10, None, None, None, "corpo libero", None, None, None, None],
    ["FB-A", 4, 1, "Legs · Bulgarian Split Squat", 3, 10, 12, None, 12, "kg", None, 90, "3010", "Manubri"],
    ["COND-1", 1, 1, "Legs · Squat Jump", None, None, None, None, None, "corpo libero", None, None, None, None],
    ["COND-1", 1, 2, "Push Up", None, None, None, None, None, "corpo libero", None, None, None, None],
]
EX_SERIE = [
    ["FB-A", 4, 1, 1, 12, None, 10, 90],
    ["FB-A", 4, 1, 2, 10, None, 12, 90],
    ["FB-A", 4, 1, 3, 8, None, 14, 120],
]
EX_PROGRAMMI = [["PROG-4W", "Forza 4 settimane", "Due sedute a settimana", 4, 2, None]]
EX_PROG_GIORNI = [["PROG-4W", 1, 1, "FB-A"], ["PROG-4W", 1, 4, "COND-1"], ["PROG-4W", 2, 1, "FB-A"], ["PROG-4W", 2, 4, "COND-1"]]
EX_ASSEGNAZIONI = [
    ["atleta.esempio@email.it", "FB-A", None, "02/12/2026", "09/12/2026", "Prima seduta del mese"],
    ["atleta.esempio@email.it", None, "PROG-4W", "07/12/2026", None, None],
]

# ---------------------------------------------------------------- helpers
def make_sheet(ws, spec, examples, tab_color):
    ws.sheet_properties.tabColor = tab_color
    for c, (h, req, w, desc, vals, db) in enumerate(spec, 1):
        cell = ws.cell(1, c, h + (" *" if req else ""))
        cell.font = Font(name=F, bold=True, color="FFFFFF", size=10)
        cell.fill = H_REQ if req else H_OPT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = BORDER
        cell.comment = Comment(f"{desc}\nValori: {vals}" + (" — OBBLIGATORIO" if req else ""), "Livelapp", width=260, height=110)
        ws.column_dimensions[get_column_letter(c)].width = w
    ws.row_dimensions[1].height = 32
    for r, row in enumerate(examples, 2):
        for c, v in enumerate(row, 1):
            is_date = isinstance(v, str) and len(v) == 10 and v[2] == v[5] == "/"
            cell = ws.cell(r, c, datetime.strptime(v, "%d/%m/%Y") if is_date else v)
            if is_date:
                cell.number_format = "DD/MM/YYYY"
            cell.font = Font(name=F, size=10, italic=True, color="4A5568")
            cell.fill = EX
            cell.border = BORDER
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(spec))}1"

def col_of(spec, name):
    return get_column_letter([h for h, *_ in spec].index(name) + 1)

def add_list(ws, spec, name, ref, strict=True, rows=2000):
    dv = DataValidation(type="list", formula1=ref, allow_blank=True)
    if not strict:
        dv.errorStyle = "warning"
        dv.error = "Esercizio non presente nel catalogo pubblico: va bene se è nel tuo archivio privato."
        dv.errorTitle = "Esercizio non in catalogo"
    else:
        dv.error = "Scegli un valore dall'elenco."
        dv.errorTitle = "Valore non ammesso"
    ws.add_data_validation(dv)
    dv.add(f"{col_of(spec, name)}2:{col_of(spec, name)}{rows}")

def add_whole(ws, spec, name, lo=0, hi=100000, rows=2000):
    dv = DataValidation(type="whole", operator="between", formula1=str(lo), formula2=str(hi), allow_blank=True)
    dv.error = f"Inserisci un numero intero tra {lo} e {hi}."
    dv.errorTitle = "Numero non valido"
    ws.add_data_validation(dv)
    dv.add(f"{col_of(spec, name)}2:{col_of(spec, name)}{rows}")

def body(cell, bold=False, size=10, color="1A202C", wrap=True):
    cell.font = Font(name=F, bold=bold, size=size, color=color)
    cell.alignment = Alignment(wrap_text=wrap, vertical="top")

# ---------------------------------------------------------------- Istruzioni
ws = wb.active
ws.title = "Istruzioni"
ws.sheet_properties.tabColor = "1F3A5F"
ws.column_dimensions["A"].width = 4
ws.column_dimensions["B"].width = 110
lines = [
    ("Tracciato import massivo schede — Livelapp", "title"),
    ("Versione 1.1 · 26/11/2026 · Basato sullo schema dati attuale (workout_templates, template_blocks, template_exercises, programmi).", "sub"),
    ("", None),
    ("Come è fatto", "h"),
    ("Una scheda è composta da BLOCCHI (ognuno con un protocollo: Set, Superset, EMOM, Tabata…), e ogni blocco contiene ESERCIZI. Riscaldamento e defaticamento sono schede a parte (ruolo riscaldamento/defaticamento) collegate alla scheda principale.", None),
    ("I fogli sono collegati dal codice_scheda (scelto da te) e dal numero di blocco: Schede → Blocchi → Esercizi → Serie.", None),
    ("", None),
    ("Fogli", "h"),
    ("1. Schede (obbligatorio) — una riga per scheda.", None),
    ("2. Blocchi (obbligatorio) — una riga per blocco, in ordine. SET = esercizi singoli; ogni altro protocollo diventa un unico elemento della scheda con i suoi esercizi. I parametri del protocollo vanno qui.", None),
    ("3. Esercizi (obbligatorio) — una riga per esercizio dentro un blocco.", None),
    ("4. Serie (facoltativo) — solo per esercizi di blocchi SET con serie diverse tra loro (es. 12-10-8 reps o carichi crescenti).", None),
    ("5. Programmi + Programma_giorni (facoltativo) — programmi di più settimane: per ogni settimana e giorno indichi la scheda.", None),
    ("6. Assegnazioni (facoltativo) — per assegnare subito schede o programmi ai tuoi atleti, tramite email.", None),
    ("Dizionario campi — descrizione di ogni colonna e del campo Livelapp corrispondente. Valori ammessi — elenchi e tabella protocollo → parametri. Catalogo esercizi — i 274 esercizi pubblici.", None),
    ("", None),
    ("Cosa compilare", "h"),
    ("Intestazione blu scuro con * = colonna obbligatoria. Blu chiaro = facoltativa. Passa il mouse sull'intestazione per la spiegazione.", None),
    ("Le righe in corsivo grigio sono ESEMPI: cancellale (o sovrascrivile) prima di caricare il file.", None),
    ("Le colonne con elenco (protocollo, livello, ruolo, tipo_carico…) accettano solo i valori proposti.", None),
    ("Esercizio: usa il nome esatto del Catalogo o del tuo archivio privato. Il menu propone il catalogo pubblico, ma puoi scrivere anche i tuoi esercizi.", None),
    ("Numeri: secondi e minuti come numeri interi (90, non 1'30\"). Carichi con decimali ammessi (22,5). Date nel formato GG/MM/AAAA.", None),
    ("Range di ripetizioni: 8-10 → reps = 8, reps_max = 10. Esercizi a tempo: lascia vuote le reps e compila durata_sec.", None),
    ("", None),
    ("Regole di coerenza controllate all'import", "h"),
    ("• codice_scheda unico nel foglio Schede; ogni Blocco/Esercizio deve riferirsi a una scheda esistente.", None),
    ("• Per ogni scheda, n_blocco 1, 2, 3… senza buchi; per ogni blocco, ordine 1, 2, 3… senza buchi.", None),
    ("• Ogni blocco deve avere almeno un esercizio. SUPERSET richiede almeno 2 esercizi. scheda_riscaldamento/defaticamento devono puntare a schede con quel ruolo.", None),
    ("• I parametri obbligatori del protocollo (tabella in 'Valori ammessi') devono essere compilati.", None),
    ("• Esercizi SET: serie obbligatoria e almeno uno tra reps o durata_sec (oppure righe nel foglio Serie).", None),
    ("• I titoli non devono già esistere tra le tue schede: ricaricare lo stesso file viene bloccato per evitare doppioni.", None),
    ("• Assegnazioni: l'email deve essere di un tuo atleta attivo; indica codice_scheda OPPURE codice_programma, non entrambi.", None),
    ("• In caso di errori l'import non carica nulla e restituisce l'elenco delle righe da correggere.", None),
    ("", None),
    ("Non serve indicare", "h"),
    ("Il tuo nome utente o ID: le schede vengono create sull'account PT che esegue il caricamento.", None),
]
for i, (t, kind) in enumerate(lines, 1):
    c = ws.cell(i, 2, t)
    if kind == "title":
        body(c, bold=True, size=16, color="1F3A5F")
    elif kind == "sub":
        body(c, size=9, color="718096")
    elif kind == "h":
        body(c, bold=True, size=12, color="1F3A5F")
    else:
        body(c)

# ---------------------------------------------------------------- data sheets
sheets = [
    ("Schede", SCHEDE, EX_SCHEDE, "2B6CB0"),
    ("Blocchi", BLOCCHI, EX_BLOCCHI, "2B6CB0"),
    ("Esercizi", ESERCIZI, EX_ESERCIZI, "2B6CB0"),
    ("Serie", SERIE, EX_SERIE, "A0AEC0"),
    ("Programmi", PROGRAMMI, EX_PROGRAMMI, "A0AEC0"),
    ("Programma_giorni", PROGRAMMA_GIORNI, EX_PROG_GIORNI, "A0AEC0"),
    ("Assegnazioni", ASSEGNAZIONI, EX_ASSEGNAZIONI, "A0AEC0"),
]
created = {}
for name, spec, ex, color in sheets:
    s = wb.create_sheet(name)
    make_sheet(s, spec, ex, color)
    created[name] = s

# ---------------------------------------------------------------- Valori ammessi
va = wb.create_sheet("Valori ammessi")
va.sheet_properties.tabColor = "38A169"
lists = [("Protocolli", [p[0] for p in PROTOCOLLI]), ("Livelli", LIVELLI),
         ("Tipi scheda", TIPI_SCHEDA), ("Ruoli", RUOLI), ("Tipi carico", TIPI_CARICO)]
refs = {}
for c, (title, vals) in enumerate(lists, 1):
    h = va.cell(1, c, title)
    h.font = Font(name=F, bold=True, color="FFFFFF", size=10)
    h.fill = H_REQ
    for r, v in enumerate(vals, 2):
        va.cell(r, c, v).font = Font(name=F, size=10)
    L = get_column_letter(c)
    refs[title] = f"'Valori ammessi'!${L}$2:${L}${len(vals) + 1}"
    va.column_dimensions[L].width = 18

# protocol description table
top = 12
va.cell(top, 1, "Protocolli: descrizione").font = Font(name=F, bold=True, size=12, color="1F3A5F")
for c, h in enumerate(["protocollo", "nome in app", "descrizione"], 1):
    cell = va.cell(top + 1, c, h)
    cell.font = Font(name=F, bold=True, color="FFFFFF", size=10)
    cell.fill = H_OPT
for r, (code, label, desc) in enumerate(PROTOCOLLI, top + 2):
    for c, v in enumerate([code, label, desc], 1):
        cell = va.cell(r, c, v)
        cell.font = Font(name=F, size=10)
        cell.border = BORDER

# matrix protocol x block params
mtop = top + len(PROTOCOLLI) + 4
va.cell(mtop, 1, "Parametri del foglio Blocchi per protocollo  (O = obbligatorio · f = facoltativo · vuoto = non usato)").font = Font(name=F, bold=True, size=12, color="1F3A5F")
hdr = ["protocollo"] + [k for k, *_ in BLOCK_PARAMS] + ["note sugli esercizi del blocco"]
EX_NOTE = {
    "SET": "Ogni esercizio: serie + reps (o durata_sec) + recupero_sec. Varie serie diverse → foglio Serie.",
    "TOP_SET_BACKOFF": "Un esercizio. Carico del back off calcolato dalla % sul top set.",
    "RAMPING": "Un esercizio. Il carico lo sceglie l'atleta salendo; indica il punto di partenza in note_blocco.",
    "EMOM": "Esercizi con reps (o durata_sec) da fare in ogni round.",
    "AMRAP": "Esercizi del round con reps; ripetuti fino allo scadere di durata_min.",
    "SUPERSET": "Almeno 2 esercizi con reps (ordine 1 = A, 2 = B…).",
    "LADDER": "Esercizi senza reps: le reps sono gli scalini di scala_reps.",
    "DEAD_LADDER": "Esercizi senza reps: si parte da reps_iniziali e si sale.",
    "TABATA": "Esercizi senza reps: si lavora per lavoro_sec.",
    "HIIT": "Esercizi senza reps: si lavora per lavoro_sec.",
    "RXT": "Esercizi del round con reps.",
    "RUNNING_TOTAL": "Di solito un esercizio; l'atleta spezza target_reps come vuole.",
}
for c, h in enumerate(hdr, 1):
    cell = va.cell(mtop + 1, c, h)
    cell.font = Font(name=F, bold=True, color="FFFFFF", size=9)
    cell.fill = H_OPT
    cell.alignment = Alignment(text_rotation=90 if 1 < c < len(hdr) else 0, horizontal="center", vertical="bottom", wrap_text=True)
    cell.border = BORDER
va.row_dimensions[mtop + 1].height = 150
for r, (code, *_ ) in enumerate(PROTOCOLLI, mtop + 2):
    va.cell(r, 1, code).font = Font(name=F, bold=True, size=10)
    va.cell(r, 1).border = BORDER
    for c, (k, d, u, m) in enumerate(BLOCK_PARAMS, 2):
        flag = {"R": "O", "O": "f"}.get(m.get(code), "")
        cell = va.cell(r, c, flag)
        cell.font = Font(name=F, size=10, bold=flag == "O", color="C53030" if flag == "O" else "4A5568")
        cell.alignment = Alignment(horizontal="center")
        cell.border = BORDER
        if flag == "O":
            cell.fill = PatternFill("solid", fgColor="FED7D7")
    n = va.cell(r, len(hdr), EX_NOTE[code])
    n.font = Font(name=F, size=9)
    n.border = BORDER
for c in range(2, len(hdr)):
    va.column_dimensions[get_column_letter(c)].width = max(va.column_dimensions[get_column_letter(c)].width or 0, 5)
va.column_dimensions["C"].width = 60
va.column_dimensions[get_column_letter(len(hdr))].width = 70

# ---------------------------------------------------------------- Catalogo
cat = wb.create_sheet("Catalogo esercizi")
cat.sheet_properties.tabColor = "38A169"
for c, (h, w) in enumerate([("esercizio", 52), ("categoria", 20), ("gruppi muscolari", 34), ("livello", 14)], 1):
    cell = cat.cell(1, c, h)
    cell.font = Font(name=F, bold=True, color="FFFFFF", size=10)
    cell.fill = H_REQ
    cat.column_dimensions[get_column_letter(c)].width = w
for r, e in enumerate(catalog, 2):
    for c, v in enumerate([e["name"], e["category"], ", ".join(e.get("muscle_groups") or []), e["difficulty_level"]], 1):
        cat.cell(r, c, v).font = Font(name=F, size=10)
cat.freeze_panes = "A2"
cat.auto_filter.ref = f"A1:D{len(catalog) + 1}"
refs["Catalogo"] = f"'Catalogo esercizi'!$A$2:$A${len(catalog) + 1}"

# ---------------------------------------------------------------- validations
S = created
add_list(S["Schede"], SCHEDE, "livello", refs["Livelli"])
add_list(S["Schede"], SCHEDE, "tipo_scheda", refs["Tipi scheda"])
add_list(S["Schede"], SCHEDE, "ruolo", refs["Ruoli"])
add_whole(S["Schede"], SCHEDE, "durata_stimata_min", 1, 600)
add_list(S["Blocchi"], BLOCCHI, "protocollo", refs["Protocolli"])
add_whole(S["Blocchi"], BLOCCHI, "n_blocco", 1, 50)
for k, d, u, m in BLOCK_PARAMS:
    if u in ("numero", "secondi", "minuti"):
        add_whole(S["Blocchi"], BLOCCHI, k, 0, 36000)
    if u == "% (1-90)":
        add_whole(S["Blocchi"], BLOCCHI, k, 1, 90)
add_list(S["Esercizi"], ESERCIZI, "esercizio", refs["Catalogo"], strict=False)
add_list(S["Esercizi"], ESERCIZI, "tipo_carico", refs["Tipi carico"])
for k in ("n_blocco", "ordine", "serie", "reps", "reps_max", "durata_sec", "recupero_sec"):
    add_whole(S["Esercizi"], ESERCIZI, k, 0, 36000)
for k in ("n_blocco", "ordine", "n_serie", "reps", "durata_sec", "recupero_sec"):
    add_whole(S["Serie"], SERIE, k, 0, 36000)
add_whole(S["Programmi"], PROGRAMMI, "settimane", 1, 104)
add_whole(S["Programmi"], PROGRAMMI, "allenamenti_settimana", 1, 14)
add_whole(S["Programma_giorni"], PROGRAMMA_GIORNI, "settimana", 1, 104)
add_whole(S["Programma_giorni"], PROGRAMMA_GIORNI, "giorno", 1, 7)

# ---------------------------------------------------------------- Dizionario campi
dz = wb.create_sheet("Dizionario campi", 1)
dz.sheet_properties.tabColor = "38A169"
cols = [("foglio", 18), ("campo", 26), ("obbligatorio", 12), ("valori / formato", 30), ("descrizione", 70), ("campo Livelapp (DB)", 40)]
for c, (h, w) in enumerate(cols, 1):
    cell = dz.cell(1, c, h)
    cell.font = Font(name=F, bold=True, color="FFFFFF", size=10)
    cell.fill = H_REQ
    dz.column_dimensions[get_column_letter(c)].width = w
r = 2
for name, spec, *_ in sheets:
    for h, req, w, desc, vals, db in spec:
        for c, v in enumerate([name, h, "sì" if req else "no", vals, desc, db], 1):
            cell = dz.cell(r, c, v)
            cell.font = Font(name=F, size=10, bold=(c == 2 and req))
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            cell.border = BORDER
        r += 1
dz.freeze_panes = "A2"
dz.auto_filter.ref = f"A1:F{r - 1}"

for s in wb.worksheets:
    s.sheet_view.zoomScale = 100
wb.save(out_path)
print("ok", out_path, "fields:", r - 2, "catalog:", len(catalog))

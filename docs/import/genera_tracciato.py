"""Genera il tracciato di import schede Livelapp (vuoto + esempio compilato) in public/.

Uso:  python genera_tracciato.py <catalogo.json> <cartella_output>
catalogo.json = esercizi pubblici [{name, category, muscle_groups, difficulty_level}]
(es. GET /rest/v1/exercises?select=name,category,muscle_groups,difficulty_level&is_public=eq.true).

Le intestazioni qui devono restare allineate a HEADERS in src/lib/import/schedeImport.ts
(il test src/lib/__tests__/schedeImport.test.ts legge l'esempio generato).
"""
import json
import os
import sys
from datetime import datetime

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

F = "Arial"
C_REQ = PatternFill("solid", fgColor="1F3A5F")   # struttura / obbligatorio
C_EX = PatternFill("solid", fgColor="2F6FB0")    # esercizio
C_BLK = PatternFill("solid", fgColor="6D5BA8")   # impostazioni protocollo
C_OPT = PatternFill("solid", fgColor="6B7F99")   # facoltativo
thin = Side(style="thin", color="D5DCE6")
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)
ROWS = 1500

PROTOCOLLI = [
    ("Set", "Ogni riga è un esercizio con le sue serie: Serie, Ripetizioni (o Secondi), Carico, Recupero. Serie diverse: 12/10/8 in Ripetizioni, 10/12/14 in Carico, 90/90/120 in Recupero."),
    ("Top Set + Back Off", "Un esercizio. Serie, Ripetizioni (obbligatorie), Carico e Recupero sono il top set. Back off facoltativo, es. 3x8 -20%."),
    ("Ramping", "Un esercizio. Ripetizioni per serie (obbligatorie) e Recupero (default 120 s). Il carico lo sale l'atleta: scrivi da dove partire nelle Note."),
    ("EMOM", "Esercizi con Ripetizioni o Secondi da fare a ogni round. Round (default 10) oppure Durata (min). Lavoro = durata del round (default 60 s)."),
    ("AMRAP", "Esercizi del giro con le Ripetizioni. Durata (min) obbligatoria."),
    ("Superset", "Almeno 2 esercizi con Ripetizioni (o Secondi) ed eventuale Carico. Serie = giri (default 3), Pausa tra esercizi (default 30 s), Pausa tra giri (default 90 s)."),
    ("Ladder", "Esercizi senza ripetizioni. Scala obbligatoria (es. 1,2,3,4), Serie = scale complete (default 3), Pausa tra esercizi = tra scalini, Pausa tra giri = tra scale."),
    ("Dead Ladder", "Esercizi senza ripetizioni. Scala = reps del primo scalino (default 1), Serie (default 3), pause come la Ladder."),
    ("Tabata", "Esercizi senza ripetizioni. Round (8), Lavoro (20 s), Pausa tra esercizi (10 s), Pausa tra giri (60 s): tutti facoltativi."),
    ("HIIT", "Esercizi senza ripetizioni. Round (4), Lavoro (40 s), Pausa tra esercizi (20 s), Pausa tra giri (60 s): tutti facoltativi."),
    ("RxT", "Esercizi con Ripetizioni, da completare il più veloce possibile. Round (default 5), Pausa tra giri = pausa massima consigliata."),
    ("Running Total", "Esercizi da spezzare come vuoi. Scala / obiettivo = totale ripetizioni da completare (obbligatorio)."),
]
LIVELLI = ["principiante", "intermedio", "avanzato", "agonista"]
TIPI = ["libera", "propedeutica"]
RUOLI = ["principale", "riscaldamento", "defaticamento"]
CARICHI = ["kg", "corpo libero", "elastico", "altro"]
GIORNI = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"]

# (intestazione, colore, larghezza, spiegazione)
SCHEDE = [
    ("Scheda *", C_REQ, 26, "Titolo della scheda. Vuoto = stessa scheda della riga sopra."),
    ("Blocco", C_REQ, 8, "Numero del blocco (1, 2, 3…). Vuoto = stesso blocco della riga sopra; un nuovo numero apre un nuovo blocco."),
    ("Protocollo", C_REQ, 18, "Basta scriverlo sulla prima riga del blocco. Vuoto = Set."),
    ("Nome blocco", C_OPT, 16, "Facoltativo: nome mostrato per il protocollo (es. Finisher)."),
    ("Esercizio *", C_EX, 34, "Dall'elenco (catalogo pubblico) o un esercizio del tuo archivio. Maiuscole e simboli · non contano."),
    ("Serie", C_EX, 7, "Set: serie dell'esercizio. Superset/Ladder/Dead Ladder: giri del blocco. Top Set: serie del top set."),
    ("Ripetizioni", C_EX, 11, "10 · range 8-10 · serie diverse 12/10/8 · a tempo 30s"),
    ("Secondi", C_EX, 8, "Tenuta o lavoro in secondi, al posto delle ripetizioni."),
    ("Carico (kg)", C_EX, 10, "Es. 22,5 · serie diverse 10/12/14"),
    ("Tipo carico", C_EX, 12, "kg · corpo libero · elastico · altro. Vuoto = kg se c'è un carico, altrimenti corpo libero."),
    ("Elastico / altro", C_EX, 13, "Colore dell'elastico o descrizione del carico."),
    ("Recupero", C_EX, 9, "Dopo ogni serie: 90 · 90s · 1'30 · 2' · serie diverse 90/90/120"),
    ("Tempo esecuzione", C_EX, 11, "TUT a 4 cifre, es. 3010 (X = esplosivo)."),
    ("Note", C_EX, 28, "Note per l'atleta sull'esercizio."),
    ("Round", C_BLK, 8, "EMOM, Tabata, HIIT, RxT: numero di round."),
    ("Durata (min)", C_BLK, 9, "AMRAP (obbligatoria) o EMOM: durata del blocco."),
    ("Lavoro (s)", C_BLK, 9, "Tabata/HIIT: secondi di lavoro. EMOM: durata del round."),
    ("Pausa tra esercizi", C_BLK, 11, "Superset, Tabata, HIIT: tra un esercizio e l'altro. Ladder: tra scalini. Formati come Recupero."),
    ("Pausa tra giri", C_BLK, 10, "Superset, Tabata, HIIT: tra giri/round. Ladder: tra scale. RxT: pausa massima."),
    ("Scala / obiettivo", C_BLK, 12, "Ladder: 1,2,3,4 · Dead Ladder: reps iniziali · Running Total: totale reps."),
    ("Back off", C_BLK, 11, "Top Set: serie x reps -percentuale, es. 3x8 -20%"),
]
DETTAGLI = [
    ("Scheda *", C_REQ, 26, "Titolo identico a quello del foglio Schede."),
    ("Ruolo", C_OPT, 14, "principale (default) · riscaldamento · defaticamento"),
    ("Riscaldamento", C_OPT, 22, "Solo schede principali: titolo di una scheda con ruolo riscaldamento."),
    ("Defaticamento", C_OPT, 22, "Solo schede principali: titolo di una scheda con ruolo defaticamento."),
    ("Descrizione", C_OPT, 34, "Descrizione o obiettivo."),
    ("Categoria", C_OPT, 14, "Testo libero, es. Forza."),
    ("Livello", C_OPT, 13, "principiante · intermedio · avanzato · agonista"),
    ("Durata (min)", C_OPT, 9, "Durata stimata. Vuoto = calcolata dall'app."),
    ("Gruppi muscolari", C_OPT, 22, "Separati da virgola."),
    ("Tag", C_OPT, 16, "Separati da virgola."),
    ("Tipo scheda", C_OPT, 12, "libera (default) · propedeutica"),
]
PROGRAMMI = [
    ("Programma *", C_REQ, 24, "Nome del programma. Vuoto = stesso programma della riga sopra."),
    ("Settimane", C_OPT, 9, "Durata totale. Vuoto = l'ultima settimana usata."),
    ("Settimana *", C_REQ, 9, "1, 2, 3…"),
    ("Giorno *", C_REQ, 11, "lunedì … domenica"),
    ("Scheda *", C_REQ, 26, "Titolo di una scheda principale."),
]
ASSEGNAZIONI = [
    ("Email atleta *", C_REQ, 28, "Email di un tuo atleta attivo."),
    ("Scheda o programma *", C_REQ, 26, "Titolo di una scheda principale o nome di un programma."),
    ("Data *", C_REQ, 11, "Scheda: giorno in cui farla. Programma: data di inizio, un lunedì."),
    ("Scadenza", C_OPT, 11, "Solo schede: entro quando completarla."),
    ("Nota", C_OPT, 28, "Solo schede: messaggio per l'atleta."),
]

EX_SCHEDE = [
    # Scheda, Blocco, Protocollo, Nome blocco, Esercizio, Serie, Ripetizioni, Secondi, Carico, Tipo carico, Elastico/altro,
    # Recupero, Tempo, Note, Round, Durata, Lavoro, Pausa esercizi, Pausa giri, Scala, Back off
    ["Riscaldamento articolare", 1, "Set", None, "Warm-up · Jumping Jacks", 2, "45s", None, None, None, None, "15s"],
    [None, None, None, None, "Warm-up · Cat Cow", 1, 10, None, None, None, None, 30, None, "Lento, respira"],
    ["Stretching finale", 1, None, None, "Stretching · Cobra Stretch", 1, None, 60, None, None, None, 0],
    ["Full Body A — Forza", 1, "Top Set + Back Off", "Trazioni pesanti", "Pull up", 1, 5, None, 10, None, None, "3'", None,
     "Zavorra in cintura, RPE 8", None, None, None, None, None, None, "3x8 -20%"],
    [None, 2, "Superset", "Spinta", "Dip · Bar Dips", 4, 8, None, None, None, None, None, None, None, None, None, None, 30, 90],
    [None, None, None, None, "Push Up · Diamond", None, 12, None, None, None, None, None, None, "Gomiti stretti"],
    [None, 3, "EMOM", "Core", "Core · Hollow Position", None, "20s", None, None, None, None, None, None, None, 10, None, 60],
    [None, None, None, None, "Core · V Ups", None, 10],
    [None, 4, "Set", None, "Legs · Bulgarian Split Squat", 3, "12/10/8", None, "10/12/14", None, None, "90/90/120", "3010", "Manubri"],
    [None, None, None, None, "Push Up · Archer", 3, "6-8", None, None, None, None, "1'"],
    ["Condizionamento Tabata", 1, "Tabata", None, "Legs · Squat Jump"],
    [None, None, None, None, "Push Up"],
]
EX_DETTAGLI = [
    ["Riscaldamento articolare", "riscaldamento", None, None, "Mobilità generale", "Warm-up", "principiante", 8],
    ["Stretching finale", "defaticamento", None, None, None, "Stretching", "principiante", 5],
    ["Full Body A — Forza", "principale", "Riscaldamento articolare", "Stretching finale",
     "Forza a corpo libero, focus tirata e spinta", "Forza", "intermedio", 60, "Schiena, Petto, Core", "forza, calisthenics"],
]
EX_PROGRAMMI = [
    ["Forza 4 settimane", 4, 1, "lunedì", "Full Body A — Forza"],
    [None, None, 1, "giovedì", "Condizionamento Tabata"],
    [None, None, 2, "lunedì", "Full Body A — Forza"],
    [None, None, 2, "giovedì", "Condizionamento Tabata"],
]
EX_ASSEGNAZIONI = [
    ["atleta.esempio@email.it", "Full Body A — Forza", "02/12/2026", "09/12/2026", "Prima seduta del mese"],
    ["atleta.esempio@email.it", "Forza 4 settimane", "07/12/2026"],
]


def header(ws, spec):
    for c, (h, fill, w, tip) in enumerate(spec, 1):
        cell = ws.cell(1, c, h)
        cell.font = Font(name=F, bold=True, color="FFFFFF", size=10)
        cell.fill = fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = BORDER
        cell.comment = Comment(tip, "Livelapp", width=280, height=90)
        ws.column_dimensions[get_column_letter(c)].width = w
    ws.row_dimensions[1].height = 34
    ws.freeze_panes = "B2"


def body(ws, spec, rows):
    for r, row in enumerate(rows, 2):
        for c in range(1, len(spec) + 1):
            v = row[c - 1] if c - 1 < len(row) else None
            is_date = isinstance(v, str) and len(v) == 10 and v[2] == v[5] == "/"
            cell = ws.cell(r, c, datetime.strptime(v, "%d/%m/%Y") if is_date else v)
            if is_date:
                cell.number_format = "DD/MM/YYYY"
            cell.font = Font(name=F, size=10, bold=(c == 1 and v is not None))
            cell.border = BORDER


def col(spec, name):
    return get_column_letter([h for h, *_ in spec].index(name) + 1)


def dropdown(ws, spec, name, ref, warn=None):
    dv = DataValidation(type="list", formula1=ref, allow_blank=True)
    if warn:
        dv.errorStyle = "warning"
        dv.errorTitle, dv.error = warn
    else:
        dv.errorTitle, dv.error = "Valore non ammesso", "Scegli un valore dall'elenco."
    ws.add_data_validation(dv)
    dv.add(f"{col(spec, name)}2:{col(spec, name)}{ROWS}")


def build(catalog, filled):
    wb = Workbook()

    ws = wb.active
    ws.title = "Istruzioni"
    ws.sheet_properties.tabColor = "1F3A5F"
    ws.column_dimensions["A"].width = 3
    ws.column_dimensions["B"].width = 22
    ws.column_dimensions["C"].width = 100
    lines = [
        ("t", "Import schede Livelapp"),
        ("s", "Tracciato v2 · " + ("ESEMPIO COMPILATO: guardalo come riferimento, poi compila il tracciato vuoto."
                                 if filled else "Compila e carica da Schede → Importa da Excel.")),
        ("", ""),
        ("h", "In 3 passi"),
        ("p", "1. Foglio Schede: una riga per esercizio, come scriveresti la scheda a mano. È l'unico foglio obbligatorio."),
        ("p", "2. Facoltativi: Dettagli schede (descrizione, livello, riscaldamento…), Programmi (più settimane), Assegnazioni (invio agli atleti)."),
        ("p", "3. Carica il file: se qualcosa non va ti diciamo foglio, riga e cosa correggere, e non viene salvato nulla."),
        ("", ""),
        ("h", "Regole"),
        ("p", "• Celle vuote in Scheda e Blocco = come la riga sopra. Scrivi il titolo solo sulla prima riga di ogni scheda."),
        ("p", "• Un blocco è un gruppo di esercizi con lo stesso protocollo. Scrivi il protocollo sulla prima riga del blocco; vuoto = Set."),
        ("p", "• Colonne blu = l'esercizio. Colonne viola = impostazioni del protocollo, da scrivere una volta per blocco."),
        ("p", "• Ripetizioni: 10 · 8-10 · 12/10/8 (serie diverse) · 30s (a tempo).  Recupero: 90 · 1'30 · 2'.  Carico: 22,5 · 10/12/14."),
        ("p", "• Esercizi: scegli dall'elenco o scrivi il nome di un tuo esercizio. Maiuscole e simboli non contano; se non lo troviamo ti suggeriamo nomi simili."),
        ("p", "• Schede e programmi si collegano per titolo: scrivili uguali in tutti i fogli. I titoli non devono già esistere tra le tue schede."),
        ("p", "• Passa il mouse sulle intestazioni delle colonne per vedere cosa scrivere."),
        ("", ""),
        ("h", "Cosa compilare per ogni protocollo"),
    ]
    for r, (kind, t) in enumerate(lines, 1):
        c = ws.cell(r, 2 if kind in ("t", "s", "h") else 3, t)
        c.font = Font(name=F, size={"t": 16, "s": 9, "h": 12}.get(kind, 10), bold=kind in ("t", "h"),
                      color={"t": "1F3A5F", "s": "6B7280", "h": "1F3A5F"}.get(kind, "1A202C"))
        c.alignment = Alignment(wrap_text=kind == "p", vertical="top")
    for r, (label, how) in enumerate(PROTOCOLLI, len(lines) + 1):
        a = ws.cell(r, 2, label)
        a.font = Font(name=F, bold=True, size=10)
        b = ws.cell(r, 3, how)
        b.font = Font(name=F, size=10)
        b.alignment = Alignment(wrap_text=True, vertical="top")
        a.border = b.border = BORDER

    S = {}
    for name, spec, ex, tab in [
        ("Schede", SCHEDE, EX_SCHEDE, "2F6FB0"),
        ("Dettagli schede", DETTAGLI, EX_DETTAGLI, "6B7F99"),
        ("Programmi", PROGRAMMI, EX_PROGRAMMI, "6B7F99"),
        ("Assegnazioni", ASSEGNAZIONI, EX_ASSEGNAZIONI, "6B7F99"),
    ]:
        s = wb.create_sheet(name)
        s.sheet_properties.tabColor = tab
        header(s, spec)
        body(s, spec, ex if filled else [])
        S[name] = s

    lists = wb.create_sheet("Elenchi")
    lists.sheet_properties.tabColor = "9CA3AF"
    refs = {}
    for c, (title, vals) in enumerate([("Protocollo", [p for p, _ in PROTOCOLLI]), ("Livello", LIVELLI), ("Tipo scheda", TIPI),
                                        ("Ruolo", RUOLI), ("Tipo carico", CARICHI), ("Giorno", GIORNI)], 1):
        h = lists.cell(1, c, title)
        h.font = Font(name=F, bold=True, color="FFFFFF")
        h.fill = C_REQ
        for r, v in enumerate(vals, 2):
            lists.cell(r, c, v).font = Font(name=F, size=10)
        L = get_column_letter(c)
        lists.column_dimensions[L].width = 20
        refs[title] = f"Elenchi!${L}$2:${L}${len(vals) + 1}"

    cat = wb.create_sheet("Catalogo esercizi")
    cat.sheet_properties.tabColor = "9CA3AF"
    for c, (h, w) in enumerate([("Esercizio", 50), ("Categoria", 18), ("Gruppi muscolari", 30), ("Livello", 13)], 1):
        cell = cat.cell(1, c, h)
        cell.font = Font(name=F, bold=True, color="FFFFFF")
        cell.fill = C_REQ
        cat.column_dimensions[get_column_letter(c)].width = w
    for r, e in enumerate(catalog, 2):
        for c, v in enumerate([e["name"], e["category"], ", ".join(e.get("muscle_groups") or []), e["difficulty_level"]], 1):
            cat.cell(r, c, v).font = Font(name=F, size=10)
    cat.freeze_panes = "A2"
    cat.auto_filter.ref = f"A1:D{len(catalog) + 1}"
    refs["Esercizio"] = f"'Catalogo esercizi'!$A$2:$A${len(catalog) + 1}"

    dropdown(S["Schede"], SCHEDE, "Protocollo", refs["Protocollo"])
    dropdown(S["Schede"], SCHEDE, "Esercizio *", refs["Esercizio"],
             warn=("Esercizio non nel catalogo", "Non è nel catalogo pubblico: va bene se è un esercizio del tuo archivio."))
    dropdown(S["Schede"], SCHEDE, "Tipo carico", refs["Tipo carico"])
    dropdown(S["Dettagli schede"], DETTAGLI, "Ruolo", refs["Ruolo"])
    dropdown(S["Dettagli schede"], DETTAGLI, "Livello", refs["Livello"])
    dropdown(S["Dettagli schede"], DETTAGLI, "Tipo scheda", refs["Tipo scheda"])
    dropdown(S["Programmi"], PROGRAMMI, "Giorno *", refs["Giorno"])
    wb.active = 1
    return wb


def main():
    catalog = json.load(open(sys.argv[1], encoding="utf-8"))
    out = sys.argv[2]
    build(catalog, False).save(os.path.join(out, "tracciato-import-schede-livelapp.xlsx"))
    build(catalog, True).save(os.path.join(out, "esempio-import-schede-livelapp.xlsx"))
    print("ok", out, len(catalog), "esercizi")


if __name__ == "__main__":
    main()

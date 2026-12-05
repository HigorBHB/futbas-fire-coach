"""
Planilha da Seleção Brasileira de Futsal.

Só abre o spreadsheet da seleção. Não usa o ID da planilha do Jaraguá
e não cai no nome padrão ("tester") se a abertura por ID falhar.
"""

from typing import Any, Dict, List, Optional
import json
import os

from sheets_app import SheetsEditor

BRAZIL_SPREADSHEET_ID = "10AbYfOVeC8QRT_3ED-nNqeBm3xX1InPeVxzN0uZgvM0"
BRAZIL_TENANT_ID = "brazil"

PRE_COLS = [
    "Qualidade Total de Recuperação",
    "Nível de fadiga",
    "Nível de sono",
    "Nível de dor",
    "Nível de estresse",
    "Nível de humor",
    "Pontos de dor",
    "Pontos de dor articular",
]
POST_COLS = [
    "Estado atual",
    "Quanto tempo de treino foi feito?",
]
HEADER = [
    "ID Treino",
    "Data",
    "Data Formatada",
    "Data/Hora",
    "Modo",
    "Período",
    "Status",
    "ID Jogador",
    "Nome Jogador",
    "Número",
    "Data/Hora Resposta",
    "Comentário",
    *PRE_COLS,
    *POST_COLS,
]


def _cell(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        return "; ".join(str(item) for item in value if item is not None and str(item) != "")
    if isinstance(value, dict):
        return json.dumps(value, ensure_ascii=False)
    return str(value)


def _mode_label(mode: Any) -> str:
    if mode == "post":
        return "Pós"
    if mode == "pre":
        return "Pré"
    return _cell(mode)


def training_to_rows(training: Dict[str, Any]) -> List[List[str]]:
    responses = training.get("responses") or []
    if not isinstance(responses, list):
        responses = []
    base = [
        _cell(training.get("id")),
        _cell(training.get("date")),
        _cell(training.get("dateFormatted")),
        _cell(training.get("datetime")),
        _mode_label(training.get("mode")),
        _cell(training.get("period")),
        _cell(training.get("status")),
    ]
    if not responses:
        return [base + [""] * (len(HEADER) - len(base))]
    rows = []
    for response in responses:
        if not isinstance(response, dict):
            response = {}
        answers = response.get("answers") or {}
        if not isinstance(answers, dict):
            answers = {}
        row = base + [
            _cell(response.get("playerId")),
            _cell(response.get("playerName")),
            _cell(response.get("playerNumber")),
            _cell(response.get("timestamp")),
            _cell(response.get("comment")),
        ]
        row.extend(_cell(answers.get(col)) for col in PRE_COLS)
        row.extend(_cell(answers.get(col)) for col in POST_COLS)
        rows.append(row)
    return rows


def _credentials():
    use_oauth = True
    credentials_path = None
    possible_paths = [
        os.getenv("GOOGLE_APPLICATION_CREDENTIALS"),
        "/etc/secrets/GOOGLE_APPLICATION_CREDENTIALS",
        "GOOGLE_APPLICATION_CREDENTIALS",
        "service-account.json",
        "futsal-476923-19e955d7ed78.json",
    ]
    for path in possible_paths:
        if path and os.path.exists(path):
            credentials_path = path
            use_oauth = False
            break
    if use_oauth:
        raw = os.getenv("GOOGLE_CREDENTIALS_JSON")
        if raw:
            json.loads(raw)
            credentials_path = "/tmp/service-account-brazil.json"
            with open(credentials_path, "w", encoding="utf-8") as handle:
                handle.write(raw)
            use_oauth = False
    if use_oauth or not credentials_path:
        raise FileNotFoundError(
            "Credencial do Google Sheets não encontrada. A planilha da seleção não foi alterada."
        )
    editor = SheetsEditor(use_oauth=False, credentials_path=credentials_path)
    if getattr(editor, "use_api_key", False) or not getattr(editor, "client", None):
        raise PermissionError("A credencial disponível não pode editar a planilha da seleção.")
    return editor


def _row_map(header: List[str], row: List[Any]) -> List[str]:
    out = []
    for index, _name in enumerate(header):
        out.append(_cell(row[index]) if index < len(row) else "")
    return out


def upsert_brazil_trainings(trainings: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Substitui as linhas dos treinos enviados e mantém todas as outras linhas."""
    incoming = [t for t in (trainings or []) if isinstance(t, dict) and t.get("id")]
    if not incoming:
        return {"success": True, "updated": 0, "message": "Nenhum treino com id."}

    editor = _credentials()
    spreadsheet = editor.client.open_by_key(BRAZIL_SPREADSHEET_ID)
    if spreadsheet.id != BRAZIL_SPREADSHEET_ID:
        raise RuntimeError("Abertura apontou para outra planilha. Nada foi gravado.")

    worksheet = None
    for title in ("Página1", "Sheet1"):
        try:
            worksheet = spreadsheet.worksheet(title)
            break
        except Exception:
            worksheet = None
    if worksheet is None:
        worksheet = spreadsheet.get_worksheet(0)
    if worksheet is None:
        worksheet = spreadsheet.add_worksheet(title="Página1", rows=1000, cols=len(HEADER))

    existing = worksheet.get_all_values() or []
    header = list(HEADER)
    if existing and existing[0] and _cell(existing[0][0]) == "ID Treino":
        header = [_cell(col) for col in existing[0]]
        for col in HEADER:
            if col not in header:
                header.append(col)
    elif existing:
        # Conteúdo antigo que não é o nosso cabeçalho fica acima do bloco novo.
        pass

    new_by_id: Dict[str, List[List[str]]] = {}
    for training in incoming:
        training_id = _cell(training.get("id"))
        mapped = []
        for raw in training_to_rows(training):
            by_name = {HEADER[i]: raw[i] if i < len(raw) else "" for i in range(len(HEADER))}
            mapped.append([by_name.get(col, "") for col in header])
        new_by_id[training_id] = mapped

    output: List[List[str]] = [header]
    inserted = set()
    data_rows = existing[1:] if existing and existing[0] and _cell(existing[0][0]) == "ID Treino" else existing
    preserved = 0
    for row in data_rows:
        if not row or not any(_cell(cell) for cell in row):
            continue
        training_id = _cell(row[0]) if row else ""
        if training_id in new_by_id:
            if training_id not in inserted:
                output.extend(new_by_id[training_id])
                inserted.add(training_id)
            continue
        output.append(_row_map(header, row))
        preserved += 1
    for training_id, rows in new_by_id.items():
        if training_id not in inserted:
            output.extend(rows)

    worksheet.update("A1", output, value_input_option="USER_ENTERED")
    old_len = len(existing)
    if old_len > len(output):
        width = max(len(header), max((len(row) for row in existing), default=0))
        blank = [[""] * width for _ in range(old_len - len(output))]
        worksheet.update(f"A{len(output) + 1}", blank, value_input_option="USER_ENTERED")
    return {
        "success": True,
        "spreadsheetId": BRAZIL_SPREADSHEET_ID,
        "updated": len(new_by_id),
        "preservedRows": preserved,
        "tenantId": BRAZIL_TENANT_ID,
    }

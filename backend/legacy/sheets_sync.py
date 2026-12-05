"""
Módulo de sincronização com Google Sheets
Sincroniza jogadores, treinos, respostas e perguntas com a planilha
"""

from sheets_app import SheetsEditor, SPREADSHEET_ID
from typing import List, Dict, Any, Optional
import json
import re


class SheetsSync:
    """Classe para sincronizar dados do app com Google Sheets"""
    
    def __init__(self, use_oauth: bool = True, credentials_path: Optional[str] = None):
        """Inicializa o sincronizador"""
        # Se credentials_path foi fornecido e não é OAuth, passa para o editor
        if credentials_path and not use_oauth:
            self.editor = SheetsEditor(use_oauth=False, credentials_path=credentials_path)
        else:
            self.editor = SheetsEditor(use_oauth=use_oauth, credentials_path=credentials_path)
        self.editor.connect(SPREADSHEET_ID)
        if self.editor.use_api_key:
            raise PermissionError("API Key não permite edição. Use OAuth ou Service Account.")
        self.spreadsheet = self.editor.spreadsheet
        
    def _get_or_create_worksheet(self, name: str) -> Any:
        """Obtém ou cria uma aba na planilha (só cria com o nome pedido: pre, pos, Jogadores, etc.)."""
        try:
            worksheet = self.spreadsheet.worksheet(name)
        except Exception:
            worksheet = self.spreadsheet.add_worksheet(title=name, rows=1000, cols=26)
        return worksheet

    def _delete_worksheet_if_exists(self, name: str) -> None:
        """Remove a aba com o nome dado se existir (evita aba 'Respostas' antiga)."""
        try:
            ws = self.spreadsheet.worksheet(name)
            self.spreadsheet.del_worksheet(ws)
            print(f"🗑️ Aba '{name}' removida (não é mais usada).")
        except Exception:
            pass  # aba não existe, nada a fazer
    
    def _update_worksheet_batch(self, worksheet, rows: List[List[Any]]):
        """Atualiza aba com lista de linhas em 2 chamadas (clear + update) para economizar quota da API."""
        worksheet.clear()
        if rows:
            worksheet.update('A1', rows, value_input_option='USER_ENTERED')

    def sync_players(self, players: List[Dict[str, Any]]):
        """Sincroniza lista de jogadores na aba 'Jogadores'"""
        worksheet = self._get_or_create_worksheet("Jogadores")
        header = [
            "ID", "Nome", "Número", "Posição", "Lateralidade",
            "Idade", "Altura (cm)", "Peso (kg)", "Categoria", "Foto (URL)",
        ]
        rows = [header]
        if players:
            for player in players:
                photo = player.get("photo")
                photo_str = self._str(photo).strip() if photo else ""
                rows.append([
                    self._str(player.get("id")),
                    self._str(player.get("name")),
                    self._str(player.get("number")),
                    self._str(player.get("position")),
                    self._str(player.get("lateralidade")),
                    self._str(player.get("age")),
                    self._str(player.get("height")),
                    self._str(player.get("weight")),
                    self._str(player.get("categoria")),
                    photo_str,
                ])
        self._update_worksheet_batch(worksheet, rows)
        print(f"✅ {len(players)} jogadores sincronizados")

    def get_players(self) -> List[Dict[str, Any]]:
        """Lê a lista de jogadores da aba 'Jogadores'. Inclui idade, peso e URL da foto quando existirem colunas."""
        try:
            worksheet = self.spreadsheet.worksheet("Jogadores")
            all_rows = worksheet.get_all_values()
            if not all_rows or len(all_rows) < 2:
                return []
            data_rows = all_rows[1:]
            result = []
            for row in data_rows:
                parsed = self._parse_jogadores_row(row)
                if parsed:
                    result.append(parsed)
            return result
        except Exception as e:
            print(f"⚠️ get_players: {e}")
            raise

    def _parse_jogadores_row(self, row: List[Any]) -> Optional[Dict[str, Any]]:
        if not row or not self._str(row[0]).strip():
            return None
        num_val = None
        if len(row) > 2 and row[2] and str(row[2]).strip():
            try:
                num_val = int(float(str(row[2]).replace(",", ".")))
            except (ValueError, TypeError):
                num_val = row[2]

        def safe_int(idx: int):
            if len(row) <= idx or not str(row[idx]).strip():
                return None
            try:
                return int(float(str(row[idx]).replace(",", ".")))
            except (ValueError, TypeError):
                return None

        def safe_float(idx: int):
            if len(row) <= idx or not str(row[idx]).strip():
                return None
            try:
                return float(str(row[idx]).replace(",", "."))
            except (ValueError, TypeError):
                return None

        age = safe_int(5) if len(row) > 5 else None
        height = safe_int(6) if len(row) > 6 else None
        weight = safe_float(7) if len(row) > 7 else None

        categoria_raw = ""
        photo_raw = ""
        if len(row) > 9:
            categoria_raw = self._str(row[8]).strip()
            photo_raw = self._str(row[9]).strip() if len(row) > 9 else ""
        elif len(row) > 8:
            photo_raw = self._str(row[8]).strip()

        photo = photo_raw if photo_raw else None

        out: Dict[str, Any] = {
            "id": self._str(row[0]).strip() or None,
            "name": self._str(row[1]).strip() if len(row) > 1 else "",
            "number": num_val if num_val is not None else (row[2] if len(row) > 2 else None),
            "position": self._str(row[3]).strip() if len(row) > 3 else "",
            "lateralidade": self._str(row[4]).strip() if len(row) > 4 else None,
        }
        if age is not None:
            out["age"] = age
        if height is not None:
            out["height"] = height
        if weight is not None:
            out["weight"] = weight
        if categoria_raw:
            out["categoria"] = categoria_raw
        if photo:
            out["photo"] = photo
        return out
    
    def _str(self, val):
        """Converte valor para string de forma segura (evita erro 500 por tipo inesperado)."""
        if val is None:
            return ""
        if isinstance(val, (list, dict)):
            return json.dumps(val, ensure_ascii=False) if val else ""
        return str(val)

    _PAIN_LABEL_ARTICULAR = {
        "1": "Ombro", "2": "Cotovelo", "3": "Punho", "4": "Quadril", "5": "Joelho",
        "6": "Tornozelo", "7": "Coluna cervical", "8": "Coluna torácica", "9": "Coluna lombar",
    }
    _PAIN_LABEL_MUSCULAR = {
        "A": "Pescoço", "B": "Trapézio", "C": "Ombro", "D": "Peitoral", "E": "Coxa ant./med.",
        "F": "Panturrilha", "G": "Abdômen", "H": "Costas", "I": "Deltoide/Ombro", "J": "Bíceps",
        "K": "Tríceps", "L": "Antebraço", "M": "Lombar", "N": "Glúteo", "O": "Adutor",
        "P": "Quadríceps", "Q": "Posterior coxa", "R": "Posterior coxa", "S": "Glúteo",
        "T": "Panturrilha", "U": "Tornozelo", "V": "Outro", "W": "Outro", "X": "Outro",
        "Y": "Outro", "Z": "Outro",
    }

    def _format_pain_answer_for_sheet(self, q_text: str, answer: Any) -> str:
        """Grava nomes legíveis no Sheets (ombro, joelho…) em vez de códigos 1–9 / A–Z."""
        if answer is None or answer == "":
            return ""
        q = (q_text or "").strip()
        if q == "Pontos de dor articular":
            return self._format_articular_pain(answer)
        if q == "Pontos de dor":
            return self._format_muscular_pain(answer)
        if isinstance(answer, list):
            return "; ".join(str(a) for a in answer)
        return str(answer)

    def _parse_articular_labels(self, answer: Any) -> List[str]:
        """Converte códigos 1–9 (ou '1 (Ombro)') em nomes da articulação."""
        if answer is None or answer == "":
            return []
        if answer == "Sem dor" or (isinstance(answer, str) and answer.strip().lower() == "sem dor"):
            return []
        tokens: List[str] = []
        if isinstance(answer, list):
            tokens = [str(c).strip() for c in answer if c and str(c).strip() not in ("", "Sem dor")]
        else:
            t = str(answer).strip()
            if not t:
                return []
            if any(sep in t for sep in (";", ",", "|")):
                tokens = [p.strip() for p in re.split(r"[;,|]", t) if p.strip()]
            elif re.match(r"^[1-9]+$", t.replace(" ", "")):
                tokens = list(t.replace(" ", ""))
            else:
                tokens = [t]
        label_by_lower = {v.lower(): v for v in self._PAIN_LABEL_ARTICULAR.values()}
        labels: List[str] = []
        for p in tokens:
            m = re.match(r"^([1-9])\s*(?:\([^)]+\))?\s*$", p)
            if m:
                labels.append(self._PAIN_LABEL_ARTICULAR.get(m.group(1), m.group(1)))
                continue
            if p in self._PAIN_LABEL_ARTICULAR:
                labels.append(self._PAIN_LABEL_ARTICULAR[p])
                continue
            known = label_by_lower.get(p.lower())
            if known:
                labels.append(known)
                continue
            labels.append(p)
        seen: set = set()
        out: List[str] = []
        for lb in labels:
            if lb not in seen:
                seen.add(lb)
                out.append(lb)
        return sorted(out, key=lambda s: s.lower())

    def _format_articular_pain(self, answer: Any) -> str:
        labels = self._parse_articular_labels(answer)
        return "; ".join(labels) if labels else ""

    def _known_muscular_label_lookup(self) -> Dict[str, str]:
        """Nomes já legíveis (valores A–Z + regiões do mapa corporal)."""
        names: Dict[str, str] = {}
        for v in self._PAIN_LABEL_MUSCULAR.values():
            names[v.lower()] = v
        body_names = [
            "Pé direito", "Pé esquerdo", "Calcanhar esquerdo", "Calcanhar direito",
            "Panturrilha esquerda", "Panturrilha direita", "Joelho direito", "Joelho esquerdo",
            "Posterior esquerdo", "Posterior direito", "Quadríceps direito", "Quadríceps esquerdo",
            "Adutor esquerdo", "Adutor direito", "Glúteo esquerdo", "Glúteo direito",
            "Abdômen", "Lombar", "Serrátil direito", "Serrátil esquerdo", "Latíssimo direito",
            "Latíssimo esquerdo", "Trapézio direito", "Trapézio esquerdo", "Ombro esquerdo",
            "Ombro direito", "Tríceps direito", "Tríceps esquerdo", "Cotovelo esquerdo",
            "Cotovelo direito", "Pescoço", "Bíceps direito", "Bíceps esquerdo",
            "Antebraço esquerdo", "Antebraço direito", "Pulso esquerdo", "Pulso direito",
            "Mão esquerda", "Mão direita", "Peitoral direito", "Peitoral esquerdo", "Quadril",
        ]
        for n in body_names:
            names[n.lower()] = n
        return names

    def _looks_like_legacy_muscular_codes(self, text: str) -> bool:
        """True só para sequências curtas de códigos A–Z (ex.: 'CDE', 'QR'), não nomes como 'Tornozelo'."""
        compact = re.sub(r"\s+", "", text)
        if not compact or len(compact) > 15:
            return False
        if not compact.isupper() or not compact.isalpha():
            return False
        return all(ch in self._PAIN_LABEL_MUSCULAR for ch in compact)

    def _format_muscular_pain(self, answer: Any) -> str:
        if isinstance(answer, str) and answer.strip().lower() in ("nenhuma", "sem dor"):
            return ""
        raw = answer
        if isinstance(answer, list):
            raw = "".join(str(a) for a in answer)
        t = str(raw).strip()
        if not t or t.lower() == "sem dor":
            return ""
        known = self._known_muscular_label_lookup()
        if t.lower() in known:
            return known[t.lower()]
        if any(sep in t for sep in (";", ",", "|")):
            parts = [p.strip() for p in t.replace("|", ";").replace(",", ";").split(";") if p.strip()]
        elif self._looks_like_legacy_muscular_codes(t):
            parts = list(re.sub(r"\s+", "", t).upper())
        else:
            parts = self._split_muscular_greedy(t)
        labels = []
        for p in parts:
            key = p.upper() if len(p) == 1 else p
            labels.append(self._PAIN_LABEL_MUSCULAR.get(key, p) if len(p) == 1 else p)
        seen = set()
        out = []
        for lb in labels:
            if lb not in seen:
                seen.add(lb)
                out.append(lb)
        return "; ".join(sorted(out, key=lambda s: s.lower()))

    def _split_muscular_greedy(self, text: str) -> List[str]:
        """Separa nomes compostos ('Ombro direito; Joelho esquerdo')."""
        known = [
            "Pé direito", "Pé esquerdo", "Calcanhar esquerdo", "Calcanhar direito",
            "Panturrilha esquerda", "Panturrilha direita", "Joelho direito", "Joelho esquerdo",
            "Posterior esquerdo", "Posterior direito", "Quadríceps direito", "Quadríceps esquerdo",
            "Adutor esquerdo", "Adutor direito", "Glúteo esquerdo", "Glúteo direito",
            "Abdômen", "Lombar", "Serrátil direito", "Serrátil esquerdo", "Latíssimo direito",
            "Latíssimo esquerdo", "Trapézio direito", "Trapézio esquerdo", "Ombro esquerdo",
            "Ombro direito", "Tríceps direito", "Tríceps esquerdo", "Cotovelo esquerdo",
            "Cotovelo direito", "Pescoço", "Bíceps direito", "Bíceps esquerdo",
            "Antebraço esquerdo", "Antebraço direito", "Pulso esquerdo", "Pulso direito",
            "Mão esquerda", "Mão direita", "Peitoral direito", "Peitoral esquerdo", "Quadril",
        ]
        s = text.strip()
        out: List[str] = []
        while s:
            s = s.lstrip()
            if not s:
                break
            best = None
            for name in known:
                if s.startswith(name) and (len(s) == len(name) or s[len(name)] in (" ", ";", ",")):
                    if not best or len(name) > len(best):
                        best = name
            if not best:
                break
            out.append(best)
            s = s[len(best):].lstrip(" ;,")
        return out if out else [text]

    def _cell_answer(self, q_text: str, answer: Any) -> str:
        q = (q_text or "").strip()
        if q in ("Pontos de dor", "Pontos de dor articular"):
            return self._str(self._format_pain_answer_for_sheet(q_text, answer))
        if isinstance(answer, list):
            return self._str("; ".join(str(a) for a in answer))
        return self._str(answer) if answer is not None and answer != "" else ""

    def _find_pre_pain_column_indices(self, header: List[str]) -> Dict[str, Optional[int]]:
        col_muscular: Optional[int] = None
        col_articular: Optional[int] = None
        for i, h in enumerate(header):
            hn = re.sub(r"\s+", " ", (h or "").strip()).lower()
            if hn == "pontos de dor" and col_muscular is None:
                col_muscular = i
            elif hn == "pontos de dor articular" and col_articular is None:
                col_articular = i
        return {"muscular": col_muscular, "articular": col_articular}

    def migrate_pre_pain_labels(self, dry_run: bool = True) -> Dict[str, Any]:
        """
        Transcreve códigos (1–9, A–Z) para nomes na aba 'pre'.
        Reescreve a aba inteira com as mesmas linhas/colunas; só altera células que mudam.
        """
        worksheet = self._get_or_create_worksheet("pre")
        all_rows = worksheet.get_all_values()
        if not all_rows:
            return {
                "success": True,
                "dry_run": dry_run,
                "total_data_rows": 0,
                "cells_changed": 0,
                "changes": [],
            }

        header = all_rows[0]
        cols = self._find_pre_pain_column_indices(header)
        col_width = len(header)
        changes: List[Dict[str, Any]] = []
        new_rows: List[List[Any]] = [header]

        for sheet_row_num, row in enumerate(all_rows[1:], start=2):
            padded = list(row) + [""] * max(0, col_width - len(row))
            padded = padded[:col_width]
            for col_key, q_text in (("muscular", "Pontos de dor"), ("articular", "Pontos de dor articular")):
                col_idx = cols.get(col_key)
                if col_idx is None or col_idx >= len(padded):
                    continue
                old_val = padded[col_idx]
                if old_val is None or str(old_val).strip() == "":
                    continue
                new_val = self._format_pain_answer_for_sheet(q_text, old_val)
                old_norm = re.sub(r"\s+", " ", str(old_val).strip())
                new_norm = re.sub(r"\s+", " ", str(new_val).strip())
                if old_norm != new_norm:
                    changes.append({
                        "row": sheet_row_num,
                        "column": header[col_idx] if col_idx < len(header) else q_text,
                        "before": old_norm,
                        "after": new_norm,
                    })
                    padded[col_idx] = new_val
            new_rows.append(padded)

        result: Dict[str, Any] = {
            "success": True,
            "dry_run": dry_run,
            "total_data_rows": len(all_rows) - 1,
            "cells_changed": len(changes),
            "changes": changes[:200],
            "changes_truncated": len(changes) > 200,
            "columns": {
                "Pontos de dor": cols.get("muscular"),
                "Pontos de dor articular": cols.get("articular"),
            },
        }

        if not dry_run and changes:
            self._update_worksheet_batch(worksheet, new_rows)
            result["message"] = f"Aba pre atualizada: {len(changes)} célula(s) transcrita(s)."
        elif dry_run:
            result["message"] = f"Simulação: {len(changes)} célula(s) seriam transcrita(s)."
        else:
            result["message"] = "Nenhuma célula precisava de transcrição."

        print(f"📋 migrate_pre_pain_labels dry_run={dry_run}: {len(changes)} alteração(ões)")
        return result

    def _normalize_duracao_cell_for_sheet(self, val: Any) -> str:
        """Remove sufixo ' min' (ex.: '40 min' → '40'). Valores já numéricos permanecem."""
        if val is None:
            return ""
        s = str(val).strip()
        if not s:
            return ""
        m = re.match(r"^(\d+)\s*min\s*$", s, re.IGNORECASE)
        if m:
            return m.group(1)
        if re.match(r"^\d+$", s):
            return s
        m2 = re.search(r"(\d+)\s*min", s, re.IGNORECASE)
        if m2:
            return m2.group(1)
        return s

    def _find_pos_duracao_column_index(self, header: List[str]) -> Optional[int]:
        """Coluna 'Quanto tempo de treino foi feito?' (geralmente coluna I = índice 8)."""
        for i, h in enumerate(header):
            hn = re.sub(r"\s+", " ", (h or "").strip()).lower()
            if hn == "quanto tempo de treino foi feito?":
                return i
        if len(header) > 8:
            return 8
        return None

    def migrate_pos_duracao_min_suffix(self, dry_run: bool = True) -> Dict[str, Any]:
        """
        Na aba 'pos', remove ' min' da coluna de duração (dados legados).
        Reescreve a aba inteira; só altera células que mudam.
        """
        worksheet = self._get_or_create_worksheet("pos")
        all_rows = worksheet.get_all_values()
        if not all_rows:
            return {
                "success": True,
                "dry_run": dry_run,
                "total_data_rows": 0,
                "cells_changed": 0,
                "changes": [],
            }

        header = all_rows[0]
        col_idx = self._find_pos_duracao_column_index(header)
        if col_idx is None:
            return {
                "success": False,
                "error": "Coluna de duração pós-treino não encontrada na aba pos.",
                "header": header,
            }

        col_width = len(header)
        col_letter = chr(ord("A") + col_idx) if col_idx < 26 else str(col_idx)
        changes: List[Dict[str, Any]] = []
        new_rows: List[List[Any]] = [header]

        for sheet_row_num, row in enumerate(all_rows[1:], start=2):
            padded = list(row) + [""] * max(0, col_width - len(row))
            padded = padded[:col_width]
            old_val = padded[col_idx]
            if old_val is None or str(old_val).strip() == "":
                new_rows.append(padded)
                continue
            new_val = self._normalize_duracao_cell_for_sheet(old_val)
            old_norm = str(old_val).strip()
            new_norm = str(new_val).strip()
            if old_norm != new_norm:
                changes.append({
                    "row": sheet_row_num,
                    "column": header[col_idx] if col_idx < len(header) else "duracao",
                    "column_index": col_idx,
                    "column_letter": col_letter,
                    "before": old_norm,
                    "after": new_norm,
                })
                padded[col_idx] = new_val
            new_rows.append(padded)

        result: Dict[str, Any] = {
            "success": True,
            "dry_run": dry_run,
            "total_data_rows": len(all_rows) - 1,
            "cells_changed": len(changes),
            "changes": changes[:200],
            "changes_truncated": len(changes) > 200,
            "column": {
                "header": header[col_idx] if col_idx < len(header) else "",
                "index": col_idx,
                "letter": col_letter,
            },
        }

        if not dry_run and changes:
            self._update_worksheet_batch(worksheet, new_rows)
            result["message"] = (
                f"Aba pos atualizada: {len(changes)} célula(s) na coluna {col_letter} "
                f"({header[col_idx] if col_idx < len(header) else 'duração'})."
            )
        elif dry_run:
            result["message"] = (
                f"Simulação: {len(changes)} célula(s) na coluna {col_letter} "
                f"seriam convertidas para só número."
            )
        else:
            result["message"] = "Nenhuma célula com ' min' encontrada na coluna de duração."

        print(f"📋 migrate_pos_duracao_min_suffix dry_run={dry_run}: {len(changes)} alteração(ões)")
        return result

    def sync_trainings(self, trainings: List[Dict[str, Any]]):
        """Sincroniza lista de treinos na aba 'Treinos'"""
        worksheet = self._get_or_create_worksheet("Treinos")
        header = ["ID", "Data", "Data Formatada", "Data/Hora", "Modo", "Período", "Jogadores IDs", "Número de Respostas"]
        rows = [header]
        if trainings:
            for training in trainings:
                player_ids_raw = training.get("playerIds") or training.get("player_ids") or []
                if not isinstance(player_ids_raw, list):
                    player_ids_raw = []
                player_ids = ",".join(str(pid) for pid in player_ids_raw)
                responses_list = training.get("responses") or []
                num_responses = len(responses_list) if isinstance(responses_list, list) else 0
                rows.append([
                    self._str(training.get("id")),
                    self._str(training.get("date")),
                    self._str(training.get("dateFormatted")),
                    self._str(training.get("datetime")),
                    self._str(training.get("mode")),
                    self._str(training.get("period")),
                    player_ids,
                    str(num_responses),
                ])
        self._update_worksheet_batch(worksheet, rows)
        print(f"✅ {len(trainings)} treinos sincronizados")
    
    def sync_responses(self, responses: List[Dict[str, Any]], questions: Dict[str, List[Dict[str, Any]]], trainings: Optional[List[Dict[str, Any]]] = None):
        """Sincroniza respostas nas abas 'pre' e 'pos' (coluna H = Estado atual). Remove aba 'Respostas' se existir."""
        # Remover aba antiga "Respostas" se existir (só usamos "pre" e "pos")
        self._delete_worksheet_if_exists("Respostas")
        self._delete_worksheet_if_exists("Respostas Pós Treino")

        # Coletar respostas: de training.responses e também do array "responses" (totem pode só enviar responses)
        all_responses = []
        seen = set()  # (playerId, trainingId, mode, timestamp) para evitar duplicata
        if trainings:
            for training in trainings:
                training_responses = training.get("responses", [])
                for resp in training_responses:
                    key = (resp.get("playerId"), training.get("id"), training.get("mode", ""), resp.get("timestamp", ""))
                    if key not in seen:
                        seen.add(key)
                        all_responses.append({
                            **resp,
                            "mode": training.get("mode", ""),
                            "trainingId": training.get("id", ""),
                            "trainingDate": training.get("dateFormatted", training.get("date", ""))
                        })
        # Incluir respostas do payload (ex.: totem que não salva no treino)
        for resp in (responses or []):
            key = (resp.get("playerId"), resp.get("trainingId", ""), resp.get("mode", ""), resp.get("timestamp", ""))
            if key not in seen:
                seen.add(key)
                all_responses.append({
                    **resp,
                    "mode": resp.get("mode", ""),
                    "trainingId": resp.get("trainingId", ""),
                    "trainingDate": resp.get("trainingDate", resp.get("dateFormatted", ""))
                })

        pre_responses = [r for r in all_responses if r.get("mode") == "pre"]
        post_responses = [r for r in all_responses if r.get("mode") == "post"]

        # Perguntas de pré e pós (ordem das colunas)
        pre_questions = []
        for q in questions.get("pre", []):
            t = q.get("texto", "")
            if t:
                pre_questions.append(t)

        post_questions = []
        for q in questions.get("post", []):
            t = q.get("texto", "")
            if t:
                post_questions.append(t)

        # --- Aba "pre": formato igual ao tester - pre.csv (referência) ---
        # Colunas: ID Treino, Data Treino, Modo, ID Jogador, Nome Jogador, Data/Hora, Comentário, depois uma coluna por pergunta (sem "Estado atual")
        worksheet_pre = self._get_or_create_worksheet("pre")
        header_pre = [
            "ID Treino", "Data Treino", "Modo", "ID Jogador", "Nome Jogador", "Data/Hora", "Comentário"
        ] + pre_questions
        rows_pre = [header_pre]
        for response in pre_responses:
            answers = response.get("answers", {}) or {}
            row = [
                self._str(response.get("trainingId", "")),
                self._str(response.get("trainingDate", "")),
                "Pré",
                self._str(response.get("playerId", response.get("playerNumber", ""))),
                self._str(response.get("playerName", "")),
                self._str(response.get("timestamp", "")),
                self._str(response.get("comment", "")),
            ]
            # Se answers vier como lista por índice (fallback), usar por posição
            answers_list = response.get("answers_list")
            if answers_list is None and isinstance(answers, list):
                answers_list = answers
            for idx, q_text in enumerate(pre_questions):
                answer = ""
                if isinstance(answers, dict):
                    answer = answers.get(q_text)
                    if answer is None and q_text:
                        for k, v in answers.items():
                            if (k or "").strip() == (q_text or "").strip():
                                answer = v
                                break
                if answer is None and answers_list is not None and 0 <= idx < len(answers_list):
                    answer = answers_list[idx]
                row.append(self._cell_answer(q_text, answer))
            rows_pre.append(row)
        self._update_worksheet_batch(worksheet_pre, rows_pre)
        print(f"✅ {len(pre_responses)} respostas (pré-treino) sincronizadas na aba pre")
        for i, r in enumerate(pre_responses):
            name = r.get("playerName", "")
            n_answers = len(r.get("answers") or {})
            print(f"   [DEBUG] pré resposta {i+1}: jogador={name}, respostas={n_answers}")

        # --- Aba "pos": uma coluna por pergunta (igual ao pre) ---
        # Colunas: ID Treino, Data Treino, Modo, ID Jogador, Nome Jogador, Data/Hora, Comentário, depois uma por pergunta
        worksheet_pos = self._get_or_create_worksheet("pos")
        header_post = [
            "ID Treino", "Data Treino", "Modo", "ID Jogador", "Nome Jogador", "Data/Hora", "Comentário"
        ] + post_questions
        rows_post = [header_post]
        for response in post_responses:
            answers = response.get("answers", {}) or {}
            row = [
                self._str(response.get("trainingId", "")),
                self._str(response.get("trainingDate", "")),
                "Pós",
                self._str(response.get("playerId", response.get("playerNumber", ""))),
                self._str(response.get("playerName", "")),
                self._str(response.get("timestamp", "")),
                self._str(response.get("comment", "")),
            ]
            for q_text in post_questions:
                answer = answers.get(q_text)
                if answer is None and q_text:
                    for k, v in answers.items():
                        if (k or "").strip() == (q_text or "").strip():
                            answer = v
                            break
                row.append(self._cell_answer(q_text, answer))
            rows_post.append(row)
        self._update_worksheet_batch(worksheet_pos, rows_post)
        if post_responses:
            print(f"✅ {len(post_responses)} respostas (pós-treino) sincronizadas na aba pos (uma coluna por pergunta)")
        else:
            print("ℹ️ Aba 'pos' criada/atualizada (sem linhas de pós-treino ainda)")

    def sync_single_training_responses(self, training: Dict[str, Any], questions: Dict[str, List[Dict[str, Any]]]):
        """Atualiza o Sheets apenas com as respostas de um treino: remove linhas antigas desse treino e adiciona as atuais."""
        training_id = self._str(training.get("id", ""))
        training_responses = training.get("responses", [])
        all_responses = []
        for resp in training_responses:
            all_responses.append({
                **resp,
                "mode": training.get("mode", ""),
                "trainingId": training.get("id", ""),
                "trainingDate": training.get("dateFormatted", training.get("date", ""))
            })
        pre_responses = [r for r in all_responses if r.get("mode") == "pre"]
        post_responses = [r for r in all_responses if r.get("mode") == "post"]
        pre_questions = [q.get("texto", "") for q in questions.get("pre", []) if q.get("texto")]
        post_questions = [q.get("texto", "") for q in questions.get("post", []) if q.get("texto")]

        def build_pre_row(response):
            answers = response.get("answers", {}) or {}
            row = [
                self._str(response.get("trainingId", "")),
                self._str(response.get("trainingDate", "")),
                "Pré",
                self._str(response.get("playerId", response.get("playerNumber", ""))),
                self._str(response.get("playerName", "")),
                self._str(response.get("timestamp", "")),
                self._str(response.get("comment", "")),
            ]
            for q_text in pre_questions:
                row.append(self._cell_answer(q_text, answers.get(q_text)))
            return row

        def build_post_row(response):
            answers = response.get("answers", {}) or {}
            row = [
                self._str(response.get("trainingId", "")),
                self._str(response.get("trainingDate", "")),
                "Pós",
                self._str(response.get("playerId", response.get("playerNumber", ""))),
                self._str(response.get("playerName", "")),
                self._str(response.get("timestamp", "")),
                self._str(response.get("comment", "")),
            ]
            for q_text in post_questions:
                row.append(self._cell_answer(q_text, answers.get(q_text)))
            return row

        worksheet_pre = self._get_or_create_worksheet("pre")
        all_rows_pre = worksheet_pre.get_all_values()
        header_pre = (all_rows_pre[0] if all_rows_pre else ["ID Treino", "Data Treino", "Modo", "ID Jogador", "Nome Jogador", "Data/Hora", "Comentário"] + pre_questions)
        if len(header_pre) < 7 + len(pre_questions):
            header_pre = header_pre + [""] * (7 + len(pre_questions) - len(header_pre))
        kept_pre = [r for r in (all_rows_pre[1:] if len(all_rows_pre) > 1 else []) if (r[0] if len(r) > 0 else "") != training_id]
        new_pre = [build_pre_row(r) for r in pre_responses]
        rows_pre = [header_pre] + kept_pre + new_pre
        self._update_worksheet_batch(worksheet_pre, rows_pre)
        print(f"✅ Respostas do treino {training_id} (pré): {len(new_pre)} linha(s) atualizadas na aba pre")

        worksheet_pos = self._get_or_create_worksheet("pos")
        header_post = ["ID Treino", "Data Treino", "Modo", "ID Jogador", "Nome Jogador", "Data/Hora", "Comentário"] + post_questions
        all_rows_pos = worksheet_pos.get_all_values()
        kept_pos = [r for r in (all_rows_pos[1:] if len(all_rows_pos) > 1 else []) if (r[0] if len(r) > 0 else "") != training_id]
        new_pos = [build_post_row(r) for r in post_responses]
        rows_post = [header_post] + kept_pos + new_pos
        self._update_worksheet_batch(worksheet_pos, rows_post)
        print(f"✅ Respostas do treino {training_id} (pós): {len(new_pos)} linha(s) atualizadas na aba pos")

        # Atualizar aba Treinos: inserir/atualizar linha deste treino
        worksheet_treinos = self._get_or_create_worksheet("Treinos")
        header_treinos = ["ID", "Data", "Data Formatada", "Data/Hora", "Modo", "Período", "Jogadores IDs", "Número de Respostas"]
        all_rows_treinos = worksheet_treinos.get_all_values()
        data_rows_treinos = all_rows_treinos[1:] if len(all_rows_treinos) > 1 else []
        kept_treinos = [r for r in data_rows_treinos if (r[0] if len(r) > 0 else "") != training_id]
        player_ids_raw = training.get("playerIds") or training.get("player_ids") or []
        if not isinstance(player_ids_raw, list):
            player_ids_raw = []
        player_ids_str = ",".join(str(pid) for pid in player_ids_raw)
        num_responses = len(training_responses) if isinstance(training_responses, list) else 0
        new_row_treinos = [
            self._str(training.get("id")),
            self._str(training.get("date")),
            self._str(training.get("dateFormatted")),
            self._str(training.get("datetime")),
            self._str(training.get("mode")),
            self._str(training.get("period")),
            player_ids_str,
            str(num_responses),
        ]
        rows_treinos = [header_treinos] + kept_treinos + [new_row_treinos]
        self._update_worksheet_batch(worksheet_treinos, rows_treinos)
        print(f"✅ Treino {training_id} registrado na aba Treinos")

    def sync_questions(self, questions: Dict[str, List[Dict[str, Any]]]):
        """Sincroniza configuração de perguntas na aba 'Perguntas'"""
        worksheet = self._get_or_create_worksheet("Perguntas")
        header = ["Modo", "Tipo", "Texto", "Opções", "Imagem"]
        rows = [header]
        for mode in ["pre", "post"]:
            for q in questions.get(mode, []):
                opcoes = "; ".join(q.get("opcoes", [])) if q.get("opcoes") else ""
                rows.append([
                    "Pré" if mode == "pre" else "Pós",
                    self._str(q.get("tipo")),
                    self._str(q.get("texto")),
                    self._str(opcoes),
                    self._str(q.get("imagem")),
                ])
        self._update_worksheet_batch(worksheet, rows)
        total = len(questions.get("pre", [])) + len(questions.get("post", []))
        print(f"✅ {total} perguntas sincronizadas")
    
    def sync_all(self, players: List[Dict], trainings: List[Dict], 
                 responses: List[Dict], questions: Dict[str, List[Dict]]):
        """Sincroniza todos os dados de uma vez"""
        print("🔄 Iniciando sincronização completa...")
        self.sync_players(players)
        self.sync_trainings(trainings)
        self.sync_responses(responses, questions, trainings)
        self.sync_questions(questions)
        print("✅ Sincronização completa finalizada!")

    def get_pre_last_rows(self, n: int = 5) -> List[List[Any]]:
        """Lê as últimas N linhas da aba 'pre' (para verificação após teste). Retorna lista de linhas (cada linha é lista de células)."""
        try:
            worksheet = self.spreadsheet.worksheet("pre")
            all_rows = worksheet.get_all_values()
            if not all_rows:
                return []
            # Primeira linha é cabeçalho; pegar últimas n linhas de dados
            header = all_rows[0]
            data_rows = all_rows[1:] if len(all_rows) > 1 else []
            last_n = data_rows[-n:] if len(data_rows) >= n else data_rows
            return [header] + last_n
        except Exception as e:
            print(f"⚠️ get_pre_last_rows: {e}")
            return []

    def _get_or_create_worksheet_append(self, name: str, header: List[Any]) -> Any:
        """Obtém ou cria uma aba (no final da planilha) e garante que a primeira linha seja o header."""
        try:
            worksheet = self.spreadsheet.worksheet(name)
        except Exception:
            worksheet = self.spreadsheet.add_worksheet(title=name, rows=1000, cols=26)
        all_rows = worksheet.get_all_values()
        if not all_rows:
            worksheet.update('A1', [header], value_input_option='USER_ENTERED')
        return worksheet

    def append_game(self, payload: Dict[str, Any]) -> None:
        """
        Acrescenta um jogo nas abas 'Jogos' e 'Jogos_Logs' (cria as abas no final se não existirem).
        payload: gameId, datetime, teamName, note, logs[], minutesPerPlayer[],
        playerSummaries[] (incl. positionBreakdownText, stintsDetailText),
        playerPositionTimes[] (opcional: uma linha por jogador+posição → aba Jogos_Tempo_Posicao).
        """
        game_id = self._str(payload.get("gameId", ""))
        dt_raw = self._str(payload.get("datetime", ""))
        team = self._str(payload.get("teamName", ""))
        note = self._str(payload.get("note", ""))
        # date e time para exibição (opcional)
        date_display = self._str(payload.get("date", ""))
        time_display = self._str(payload.get("time", ""))
        if not date_display and dt_raw:
            try:
                from datetime import datetime as dt_parse
                d = dt_parse.fromisoformat(dt_raw.replace("Z", "+00:00"))
                date_display = d.strftime("%d/%m/%Y")
                time_display = d.strftime("%H:%M")
            except Exception:
                date_display = dt_raw
                time_display = ""

        # Aba Jogos: ID Jogo, Data, Horário, Time, ID Jogador, Nome, Número, Minutos
        header_jogos = ["ID Jogo", "Data", "Horário", "Time", "ID Jogador", "Nome", "Número", "Minutos"]
        ws_jogos = self._get_or_create_worksheet_append("Jogos", header_jogos)
        minutes_list = payload.get("minutesPerPlayer") or []
        rows_jogos = []
        for m in minutes_list:
            rows_jogos.append([
                game_id,
                date_display,
                time_display,
                team,
                self._str(m.get("playerId")),
                self._str(m.get("name")),
                self._str(m.get("number")),
                self._str(m.get("minutes")),
            ])
        if rows_jogos:
            ws_jogos.append_rows(rows_jogos, value_input_option='USER_ENTERED')

        # Aba Jogos_Logs: + coluna duração na saída (mm:ss) quando houver durationMs
        header_logs = [
            "ID Jogo",
            "Data/Hora",
            "Minuto do jogo",
            "ID Jogador",
            "Nome",
            "Número",
            "Evento",
            "Posição",
            "Duração saída",
        ]
        ws_logs = self._get_or_create_worksheet_append("Jogos_Logs", header_logs)
        logs_list = payload.get("logs") or []
        rows_logs = []
        for ev in logs_list:
            at_ms = ev.get("atMs", 0)
            min_label = self._str(ev.get("minuteLabel", ""))
            if not min_label and isinstance(at_ms, (int, float)):
                total_m = at_ms / 60000
                m = int(total_m)
                s = int((total_m - m) * 60)
                min_label = f"{m}:{s:02d}"
            dur_lbl = ""
            if ev.get("type") == "OUT" and ev.get("durationMs") is not None:
                try:
                    ms = float(ev["durationMs"])
                    dm = int(ms // 60000)
                    ds = int((ms % 60000) // 1000)
                    dur_lbl = f"{dm}:{ds:02d}"
                except (TypeError, ValueError):
                    dur_lbl = ""
            ev_type = ev.get("type")
            if ev_type == "IN":
                event_cell = "Entrada"
            elif ev_type == "OUT":
                event_cell = "Saída"
            elif ev_type == "GAME_EVENT":
                event_cell = self._str(ev.get("eventType", "Evento"))
            else:
                event_cell = self._str(ev_type or "")
            rows_logs.append([
                game_id,
                self._str(ev.get("timestamp", dt_raw)),
                min_label,
                self._str(ev.get("playerId")),
                self._str(ev.get("playerName")),
                self._str(ev.get("number")),
                event_cell,
                self._str(ev.get("posLabel", ev.get("posId", ""))),
                dur_lbl,
            ])
        if rows_logs:
            ws_logs.append_rows(rows_logs, value_input_option='USER_ENTERED')

        # Resumo por jogador: entradas, tempos, detalhe textual das permanências
        header_elenco = [
            "ID Jogo",
            "ID Jogador",
            "Nome",
            "Número",
            "Qtd entradas",
            "Tempo total em quadra",
            "Tempo no banco",
            "Tempo por posição",
            "Detalhe permanências",
        ]
        ws_elenco = self._get_or_create_worksheet_append("Jogos_Elenco", header_elenco)
        summaries = payload.get("playerSummaries") or []
        rows_elenco = []
        for s in summaries:
            rows_elenco.append([
                game_id,
                self._str(s.get("playerId")),
                self._str(s.get("name")),
                self._str(s.get("number")),
                self._str(s.get("entryCount", "")),
                self._str(s.get("totalOnFieldLabel", "")),
                self._str(s.get("benchLabel", "")),
                self._str(s.get("positionBreakdownText", "")),
                self._str(s.get("stintsDetailText", "")),
            ])
        if rows_elenco:
            ws_elenco.append_rows(rows_elenco, value_input_option='USER_ENTERED')

        header_pos_time = [
            "ID Jogo",
            "ID Jogador",
            "Nome",
            "Número",
            "Posição",
            "Tempo",
            "Tempo (ms)",
        ]
        ws_pos_time = self._get_or_create_worksheet_append("Jogos_Tempo_Posicao", header_pos_time)
        pos_rows = payload.get("playerPositionTimes") or []
        rows_pos_time = []
        for r in pos_rows:
            rows_pos_time.append([
                game_id,
                self._str(r.get("playerId")),
                self._str(r.get("name")),
                self._str(r.get("number")),
                self._str(r.get("posLabel", r.get("posId", ""))),
                self._str(r.get("timeLabel", "")),
                self._str(r.get("timeMs", "")),
            ])
        if rows_pos_time:
            ws_pos_time.append_rows(rows_pos_time, value_input_option='USER_ENTERED')

        print(
            f"✅ Jogo {game_id} registrado: {len(rows_jogos)} Jogos, "
            f"{len(rows_logs)} Jogos_Logs, {len(rows_elenco)} Jogos_Elenco, "
            f"{len(rows_pos_time)} Jogos_Tempo_Posicao"
        )

    def upsert_campin_live(self, payload: Dict[str, Any]) -> None:
        """
        Atualiza ou insere linha na aba Campin_Live (snapshot JSON para dash tático em tempo real).
        Colunas: gameId, atualizadoEm, status, time, snapshotJson
        """
        header = ["gameId", "atualizadoEm", "status", "time", "snapshotJson"]
        ws = self._get_or_create_worksheet_append("Campin_Live", header)
        rid = self._str(payload.get("gameId", ""))
        if not rid:
            raise ValueError("gameId obrigatório para Campin_Live")
        snap = payload.get("snapshot")
        if isinstance(snap, dict):
            snap_json = json.dumps(snap, ensure_ascii=False)
        else:
            snap_json = self._str(snap or "")
        max_chars = 48000
        if len(snap_json) > max_chars:
            snap_json = snap_json[:max_chars] + '..."_truncated":true}'
        row = [
            rid,
            self._str(payload.get("updatedAt", "")),
            self._str(payload.get("status", "open")),
            self._str(payload.get("teamName", "")),
            snap_json,
        ]
        # Só coluna A: menos dados que get_all_values() (economiza quota/latência)
        col_a = ws.col_values(1)
        row_idx: Optional[int] = None
        if len(col_a) > 1:
            for j in range(1, len(col_a)):
                if col_a[j] == rid:
                    row_idx = j + 1
                    break
        if row_idx is not None:
            ws.update(
                f"A{row_idx}:E{row_idx}",
                [row],
                value_input_option="USER_ENTERED",
            )
        else:
            ws.append_row(row, value_input_option="USER_ENTERED")
        print(f"✅ Campin_Live atualizado: {rid} ({row[2]})")

    def get_campin_live(self, game_id: Optional[str] = None) -> Dict[str, Any]:
        """
        Lê snapshot ao vivo. Com game_id busca essa partida; sem game_id devolve o último jogo com status 'open'.
        """
        try:
            ws = self.spreadsheet.worksheet("Campin_Live")
        except Exception:
            return {"success": True, "found": False, "snapshot": None, "message": "Aba Campin_Live ainda não existe"}

        def row_to_resp(r: List[Any]) -> Dict[str, Any]:
            snap: Any = None
            if len(r) > 4 and r[4]:
                try:
                    snap = json.loads(r[4])
                except Exception:
                    snap = None
            return {
                "success": True,
                "found": True,
                "gameId": r[0] if len(r) > 0 else "",
                "updatedAt": r[1] if len(r) > 1 else "",
                "status": r[2] if len(r) > 2 else "",
                "teamName": r[3] if len(r) > 3 else "",
                "snapshot": snap,
            }

        col_a = ws.col_values(1)
        if len(col_a) <= 1:
            return {"success": True, "found": False, "snapshot": None}

        gid = self._str(game_id).strip() if game_id else ""
        if gid:
            for j in range(1, len(col_a)):
                if col_a[j] == gid:
                    r = ws.row_values(j + 1)
                    return row_to_resp(r)
            return {"success": True, "found": False, "snapshot": None, "message": "gameId não encontrado"}

        col_c = ws.col_values(3)
        for j in range(len(col_a) - 1, 0, -1):
            st = col_c[j] if j < len(col_c) else ""
            if self._str(st) == "open":
                r = ws.row_values(j + 1)
                return row_to_resp(r)

        return {
            "success": True,
            "found": False,
            "snapshot": None,
            "message": "Nenhum jogo em aberto no Campin",
        }

    def list_game_reports(self, limit: int = 100) -> List[Dict[str, Any]]:
        """
        Lista jogos com relatório na aba Jogos (uma linha por jogador; agrupa por ID Jogo).
        Ordem: mais recentes primeiro (últimas linhas da planilha).
        """
        try:
            ws = self.spreadsheet.worksheet("Jogos")
        except Exception:
            return []
        all_rows = ws.get_all_values()
        if len(all_rows) < 2:
            return []
        out: List[Dict[str, Any]] = []
        seen = set()
        for r in all_rows[1:]:
            if len(r) < 4:
                continue
            gid = self._str(r[0]).strip()
            if not gid or gid in seen:
                continue
            seen.add(gid)
            out.append({
                "gameId": gid,
                "date": self._str(r[1]) if len(r) > 1 else "",
                "time": self._str(r[2]) if len(r) > 2 else "",
                "teamName": self._str(r[3]) if len(r) > 3 else "",
            })
        out.reverse()
        return out[: max(1, min(limit, 200))]

    def get_game_report_detail(self, game_id: str) -> Dict[str, Any]:
        """Detalhe de um jogo: minutos (aba Jogos), elenco e logs."""
        gid = self._str(game_id).strip()
        if not gid:
            raise ValueError("gameId obrigatório")

        players_minutes: List[Dict[str, Any]] = []
        meta_date = ""
        meta_time = ""
        meta_team = ""

        try:
            ws_j = self.spreadsheet.worksheet("Jogos")
            for r in ws_j.get_all_values()[1:]:
                if len(r) < 5 or self._str(r[0]).strip() != gid:
                    continue
                if not meta_date and len(r) > 3:
                    meta_date = self._str(r[1])
                    meta_time = self._str(r[2]) if len(r) > 2 else ""
                    meta_team = self._str(r[3]) if len(r) > 3 else ""
                players_minutes.append({
                    "playerId": self._str(r[4]) if len(r) > 4 else "",
                    "name": self._str(r[5]) if len(r) > 5 else "",
                    "number": self._str(r[6]) if len(r) > 6 else "",
                    "minutes": self._str(r[7]) if len(r) > 7 else "",
                })
        except Exception as e:
            print(f"⚠️ get_game_report_detail Jogos: {e}")

        elenco: List[Dict[str, Any]] = []
        try:
            ws_e = self.spreadsheet.worksheet("Jogos_Elenco")
            for r in ws_e.get_all_values()[1:]:
                if len(r) < 4 or self._str(r[0]).strip() != gid:
                    continue
                elenco.append({
                    "playerId": self._str(r[1]) if len(r) > 1 else "",
                    "name": self._str(r[2]) if len(r) > 2 else "",
                    "number": self._str(r[3]) if len(r) > 3 else "",
                    "entryCount": self._str(r[4]) if len(r) > 4 else "",
                    "totalOnField": self._str(r[5]) if len(r) > 5 else "",
                    "bench": self._str(r[6]) if len(r) > 6 else "",
                    "positionBreakdown": self._str(r[7]) if len(r) > 7 else "",
                    "stintsDetail": self._str(r[8]) if len(r) > 8 else "",
                })
        except Exception as e:
            print(f"⚠️ get_game_report_detail Elenco: {e}")

        logs: List[Dict[str, Any]] = []
        try:
            ws_l = self.spreadsheet.worksheet("Jogos_Logs")
            for r in ws_l.get_all_values()[1:]:
                if len(r) < 6 or self._str(r[0]).strip() != gid:
                    continue
                logs.append({
                    "timestamp": self._str(r[1]) if len(r) > 1 else "",
                    "minuteLabel": self._str(r[2]) if len(r) > 2 else "",
                    "playerId": self._str(r[3]) if len(r) > 3 else "",
                    "playerName": self._str(r[4]) if len(r) > 4 else "",
                    "number": self._str(r[5]) if len(r) > 5 else "",
                    "event": self._str(r[6]) if len(r) > 6 else "",
                    "position": self._str(r[7]) if len(r) > 7 else "",
                    "durationOut": self._str(r[8]) if len(r) > 8 else "",
                })
        except Exception as e:
            print(f"⚠️ get_game_report_detail Logs: {e}")

        if not players_minutes and not elenco and not logs:
            return {
                "success": False,
                "error": "Jogo não encontrado ou sem relatório nas planilhas",
                "gameId": gid,
            }

        return {
            "success": True,
            "gameId": gid,
            "date": meta_date,
            "time": meta_time,
            "teamName": meta_team,
            "playersMinutes": players_minutes,
            "elenco": elenco,
            "logs": logs,
        }

    def get_analytics_data(self) -> Dict[str, Any]:
        """Lê abas pre, pos e Jogadores para o dashboard de acompanhamento. Retorna dados estruturados para gráficos."""
        try:
            players = self.get_players()
            pre_headers = []
            pre_rows = []
            pos_headers = []
            pos_rows = []
            try:
                ws_pre = self.spreadsheet.worksheet("pre")
                all_pre = ws_pre.get_all_values()
                if all_pre:
                    pre_headers = all_pre[0]
                    pre_rows = all_pre[1:] if len(all_pre) > 1 else []
            except Exception:
                pass
            try:
                ws_pos = self.spreadsheet.worksheet("pos")
                all_pos = ws_pos.get_all_values()
                if all_pos:
                    pos_headers = all_pos[0]
                    pos_rows = all_pos[1:] if len(all_pos) > 1 else []
            except Exception:
                pass
            return {
                "success": True,
                "players": players,
                "pre": {"headers": pre_headers, "rows": pre_rows},
                "pos": {"headers": pos_headers, "rows": pos_rows},
            }
        except Exception as e:
            print(f"⚠️ get_analytics_data: {e}")
            raise


def sync_data(data_type: str, data: Any, questions: Optional[Dict] = None):
    """
    Função auxiliar para sincronizar um tipo específico de dado
    
    Args:
        data_type: 'players', 'trainings', 'responses', 'questions', ou 'all'
        data: Os dados a serem sincronizados
        questions: Perguntas (necessário apenas para sync_responses)
    """
    try:
        import os
        import json
        
        # Em produção (Render), tenta Service Account primeiro, depois OAuth
        use_oauth = True
        credentials_path = None
        
        if os.getenv('RENDER') or os.getenv('PORT'):
            # Em produção, tenta Service Account primeiro
            # Render coloca Secret Files em /etc/secrets/ ou na raiz
            possible_paths = [
                os.getenv('GOOGLE_APPLICATION_CREDENTIALS'),  # Variável de ambiente com caminho
                '/etc/secrets/GOOGLE_APPLICATION_CREDENTIALS',  # Render Secret File padrão
                'GOOGLE_APPLICATION_CREDENTIALS',  # Na raiz do projeto
                'service-account.json',  # Nome alternativo
                'futsal-476923-19e955d7ed78.json',  # Nome do arquivo existente
            ]
            
            # Tenta encontrar o arquivo
            for path in possible_paths:
                if path and os.path.exists(path):
                    credentials_path = path
                    use_oauth = False
                    print(f"📊 Service Account encontrado: {path}")
                    break
            
            # Se não encontrou arquivo, tenta ler da variável de ambiente (JSON direto)
            if use_oauth:
                creds_json_str = os.getenv('GOOGLE_CREDENTIALS_JSON')
                if creds_json_str:
                    try:
                        # Valida se é JSON válido
                        json.loads(creds_json_str)
                        # Cria arquivo temporário
                        temp_path = '/tmp/service-account.json'
                        with open(temp_path, 'w') as f:
                            f.write(creds_json_str)
                        credentials_path = temp_path
                        use_oauth = False
                        print("📊 Service Account encontrado em variável de ambiente GOOGLE_CREDENTIALS_JSON")
                    except Exception as e:
                        print(f"⚠️  Erro ao processar GOOGLE_CREDENTIALS_JSON: {e}")
                
                # Tenta também ler do Secret File do Render (conteúdo direto)
                if use_oauth:
                    secret_file_path = '/etc/secrets/GOOGLE_APPLICATION_CREDENTIALS'
                    if os.path.exists(secret_file_path):
                        # Pode ser um arquivo JSON ou caminho para arquivo
                        try:
                            with open(secret_file_path, 'r') as f:
                                content = f.read().strip()
                                # Se parece com JSON, tenta usar
                                if content.startswith('{'):
                                    json.loads(content)  # Valida
                                    temp_path = '/tmp/service-account-from-secret.json'
                                    with open(temp_path, 'w') as f:
                                        f.write(content)
                                    credentials_path = temp_path
                                    use_oauth = False
                                    print("📊 Service Account encontrado em Secret File do Render")
                                else:
                                    # Pode ser um caminho
                                    if os.path.exists(content):
                                        credentials_path = content
                                        use_oauth = False
                                        print(f"📊 Service Account encontrado no caminho: {content}")
                        except Exception as e:
                            print(f"⚠️  Erro ao ler Secret File: {e}")
            
            if use_oauth:
                print("⚠️  Service Account não encontrado, tentando OAuth...")
        
        sync = SheetsSync(use_oauth=use_oauth, credentials_path=credentials_path)
        
        if data_type == "get_players":
            players = sync.get_players()
            return {"success": True, "players": players}
        if data_type == "append_game":
            if not isinstance(data, dict):
                raise ValueError("append_game requer payload como dict com gameId, datetime, logs, minutesPerPlayer")
            sync.append_game(data)
            return {"success": True, "message": "Jogo registrado nas abas Jogos e Jogos_Logs"}
        if data_type == "upsert_campin_live":
            if not isinstance(data, dict):
                raise ValueError("upsert_campin_live requer dict com gameId e snapshot")
            sync.upsert_campin_live(data)
            return {"success": True, "message": "Campin_Live atualizado"}
        if data_type == "get_campin_live":
            return sync.get_campin_live(data)
        if data_type == "list_game_reports":
            lim = 100
            if isinstance(data, int):
                lim = data
            elif isinstance(data, dict) and data.get("limit") is not None:
                try:
                    lim = int(data["limit"])
                except (TypeError, ValueError):
                    lim = 100
            return {"success": True, "games": sync.list_game_reports(lim)}
        if data_type == "get_game_report_detail":
            if not data or not isinstance(data, str):
                raise ValueError("get_game_report_detail requer gameId string")
            return sync.get_game_report_detail(data)
        if data_type == "get_analytics":
            return sync.get_analytics_data()
        if data_type == "verify_pre":
            n = int(data) if data is not None else 5
            rows = sync.get_pre_last_rows(n)
            print(f"🔍 [DEBUG] Verificação aba pre: {len(rows)} linha(s) lida(s)")
            return {"success": True, "rows": rows}
        if data_type == "migrate_pre_pain_labels":
            dry_run = True
            if isinstance(data, dict):
                dry_run = bool(data.get("dry_run", True))
            elif data is False:
                dry_run = False
            return sync.migrate_pre_pain_labels(dry_run=dry_run)
        if data_type == "migrate_pos_duracao_min":
            dry_run = True
            if isinstance(data, dict):
                dry_run = bool(data.get("dry_run", True))
            elif data is False:
                dry_run = False
            return sync.migrate_pos_duracao_min_suffix(dry_run=dry_run)
        if data_type == "players":
            sync.sync_players(data)
        elif data_type == "trainings":
            sync.sync_trainings(data)
        elif data_type == "responses":
            if questions is None:
                raise ValueError("Perguntas são necessárias para sincronizar respostas")
            # Se data é dict com trainings, usar trainings; senão usar lista de respostas
            if isinstance(data, dict) and "trainings" in data:
                trainings = data.get("trainings")
                responses_list = data.get("responses", [])
            else:
                trainings = None
                responses_list = data if isinstance(data, list) else []
            sync.sync_responses(responses_list, questions, trainings)
        elif data_type == "questions":
            sync.sync_questions(data)
        elif data_type == "all":
            if isinstance(data, dict) and "players" in data and "trainings" in data:
                sync.sync_all(
                    data["players"],
                    data["trainings"],
                    data.get("responses", []),
                    data.get("questions", {"pre": [], "post": []})
                )
            else:
                raise ValueError("Para 'all', data deve ser um dict com 'players', 'trainings', etc.")
        elif data_type == "single_training":
            if isinstance(data, dict) and "training" in data and "questions" in data:
                sync.sync_single_training_responses(data["training"], data["questions"])
            else:
                raise ValueError("Para 'single_training', data deve ser um dict com 'training' e 'questions'.")
        else:
            raise ValueError(f"Tipo de dado desconhecido: {data_type}")
        
        return {"success": True, "message": f"Dados sincronizados com sucesso"}
    except Exception as e:
        print(f"❌ Erro ao sincronizar: {e}")
        return {"success": False, "error": str(e)}

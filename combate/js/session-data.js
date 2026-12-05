/**
 * Forma do check-in no Firestore.
 * O documento guarda mapas aninhados `pre.{fighterId}` e `post.{fighterId}`.
 * `setDoc` não trata ponto como caminho: uma chave `` `${mode}.${id}` `` vira campo literal
 * e o app, ao ler `s.pre[id]`, perde o check-in depois do reload.
 * Sessões antigas ainda têm esse campo literal; a leitura junta os dois formatos.
 */

export function entryWrite(mode, fighterId, data) {
  if (mode !== "pre" && mode !== "post") throw new Error("Modo de check-in inválido.");
  const id = String(fighterId || "");
  if (!id || id.includes(".") || id.includes("/")) throw new Error("Id de lutador inválido.");
  return { [mode]: { [id]: data } };
}

/** Nome do campo literal gravado por engano. Um segmento só, para apagar com FieldPath. */
export function legacyFieldName(mode, fighterId) {
  return mode + "." + fighterId;
}

export function sessionMapsFromDoc(data) {
  const src = data && typeof data === "object" ? data : {};
  const fold = (mode) => {
    const raw = src[mode];
    const map = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
    const prefix = mode + ".";
    for (const [key, value] of Object.entries(src)) {
      if (!key.startsWith(prefix)) continue;
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const id = key.slice(prefix.length);
      if (!id || Object.prototype.hasOwnProperty.call(map, id)) continue;
      map[id] = value;
    }
    return map;
  };
  return { pre: fold("pre"), post: fold("post") };
}

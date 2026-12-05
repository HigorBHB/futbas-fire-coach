import { todayStr } from "./store.js";

const DAY = 86400000;

export function parseDay(str) {
  const [y, m, d] = String(str || "").split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function daysAgo(dateStr, ref = todayStr()) {
  return Math.round((parseDay(ref) - parseDay(dateStr)) / DAY);
}

const norm = (v, min, max) => (v == null || v === "" ? null : Math.max(0, Math.min(1, (Number(v) - min) / (max - min))));

/**
 * Prontidão 0–100: média das escalas de bem-estar (TQR + sono, fadiga, dor, estresse, humor),
 * com penalização por desidratação e por regiões com dor/lesão.
 */
export function readiness(pre) {
  if (!pre) return null;
  const parts = [
    norm(pre.recovery, 6, 20),
    norm(pre.sleep, 1, 5),
    norm(pre.fatigue, 1, 5),
    norm(pre.soreness, 1, 5),
    norm(pre.stress, 1, 5),
    norm(pre.mood, 1, 5)
  ].filter((v) => v != null);
  if (!parts.length) return null;
  let score = (parts.reduce((a, b) => a + b, 0) / parts.length) * 100;
  const urine = Number(pre.hydration) || 0;
  if (urine >= 7) score -= 12;
  else if (urine >= 5) score -= 6;
  score -= Math.min(20, (pre.pain || []).length * 5);
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function statusOf(score) {
  if (score == null) return "none";
  if (score >= 75) return "green";
  if (score >= 55) return "amber";
  return "red";
}

export const STATUS_LABEL = { green: "Pronto", amber: "Atenção", red: "Vermelho", none: "Sem check-in" };
export const STATUS_COLOR = { green: "var(--green)", amber: "var(--amber)", red: "var(--red)", none: "var(--mute)" };

export const sessionLoad = (post) => (post ? Math.round((Number(post.pse) || 0) * (Number(post.minutes) || 0)) : 0);

/** Histórico de um lutador, do mais antigo ao mais recente. */
export function history(sessions, fighterId) {
  return sessions
    .filter((s) => s.pre[fighterId] || s.post[fighterId])
    .map((s) => ({ session: s, date: s.date, pre: s.pre[fighterId] || null, post: s.post[fighterId] || null }))
    .sort((a, b) => (a.date + a.session.createdAt).localeCompare(b.date + b.session.createdAt));
}

export function loadInWindow(hist, fromDaysAgo, toDaysAgo, ref = todayStr()) {
  return hist.reduce((sum, h) => {
    const d = daysAgo(h.date, ref);
    return d >= fromDaysAgo && d <= toDaysAgo ? sum + sessionLoad(h.post) : sum;
  }, 0);
}

/** ACWR só com base real: um treino isolado não vira razão 4 nem "risco alto". */
export function acwr(hist, ref = todayStr()) {
  const acute = loadInWindow(hist, 0, 6, ref);
  const chronicTotal = loadInWindow(hist, 0, 27, ref);
  const chronic = chronicTotal / 4;
  const loaded = hist.filter((h) => sessionLoad(h.post) > 0 && daysAgo(h.date, ref) <= 27);
  const weeks = new Set(loaded.map((h) => Math.floor(daysAgo(h.date, ref) / 7)));
  const enough = loaded.length >= 4 && weeks.size >= 2;
  return {
    acute,
    chronic: Math.round(chronic),
    ratio: enough && chronic > 0 ? acute / chronic : null,
    sessions: loaded.length
  };
}

export function acwrZone(ratio) {
  if (ratio == null) return { cls: "dim", label: "Sem base" };
  if (ratio < 0.8) return { cls: "dim", label: "Subcarga" };
  if (ratio <= 1.3) return { cls: "green", label: "Zona ideal" };
  if (ratio <= 1.5) return { cls: "amber", label: "Atenção" };
  return { cls: "red", label: "Risco alto" };
}

export function weeklyLoads(hist, weeks = 4, ref = todayStr()) {
  const out = [];
  for (let w = weeks - 1; w >= 0; w--) out.push(loadInWindow(hist, w * 7, w * 7 + 6, ref));
  return out;
}

export function lastPre(hist) {
  for (let i = hist.length - 1; i >= 0; i--) if (hist[i].pre) return hist[i];
  return null;
}

export function lastWeight(hist) {
  for (let i = hist.length - 1; i >= 0; i--) {
    const w = hist[i].pre && Number(hist[i].pre.weight);
    if (w) return { weight: w, date: hist[i].date };
  }
  return null;
}

/**
 * Sinais que vetam sparring: prontidão vermelha, pancada na cabeça nas últimas 72h,
 * ou dor em cabeça/pescoço no check-in mais recente.
 */
export function sparringFlags(hist, ref = todayStr()) {
  const flags = [];
  const lp = lastPre(hist);
  if (lp && daysAgo(lp.date, ref) <= 1) {
    if (statusOf(readiness(lp.pre)) === "red") flags.push("Prontidão baixa");
    const pain = lp.pre.pain || [];
    if (pain.some(isHeadNeck)) flags.push("Dor cabeça/pescoço");
  }
  if (hist.some((h) => h.post && h.post.headHit && daysAgo(h.date, ref) <= 3)) flags.push("Pancada na cabeça (72h)");
  return flags;
}

export function isHeadNeck(part) {
  return /pesco[cç]o|nuca|cabe[cç]a/i.test(String(part || ""));
}

/**
 * Dor aguda = regiões do check-in mais recente.
 * Dor recorrente = a mesma região em pelo menos 2 treinos, dentro de 28 dias.
 * Uma marcação num único treino nunca entra como recorrente.
 */
export function painSummary(hist, days = 28, ref = todayStr()) {
  const counts = {};
  let sessions = 0;
  hist.forEach((h) => {
    if (!h.pre || daysAgo(h.date, ref) > days) return;
    sessions += 1;
    (h.pre.pain || []).forEach((z) => { counts[z] = (counts[z] || 0) + 1; });
  });
  const lp = lastPre(hist);
  const acute = lp && daysAgo(lp.date, ref) <= 1 ? (lp.pre.pain || []).slice() : [];
  const recurrent = Object.entries(counts)
    .filter(([, n]) => n >= 2)
    .map(([part, count]) => ({ part, count }))
    .sort((a, b) => b.count - a.count);
  return { sessions, counts, acute, recurrent };
}

export function avg(values) {
  const v = values.filter((x) => x != null && !Number.isNaN(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

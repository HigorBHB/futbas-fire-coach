/**
 * Persistência do tenant Ares (Firestore, sem Sheets nem LocalStorage de dados).
 *
 *   users/{uid}                              → { tenantId: "ares", role, email }
 *   tenants/ares/roster/fighters             → { fighters: [...] }
 *   tenants/ares/trainingExports/{sessionId} → { kind: "ares-session", date, title, pre: {fighterId: {...}}, post: {fighterId: {...}} }
 *
 * Usa `roster/fighters` (e não `roster/current`) e marca as sessões com `kind`, para nunca colidir
 * com o formato do app de futebol caso alguém abra o painel legado com esta conta.
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.11.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/12.11.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  FieldPath,
  collection,
  query,
  where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.11.0/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { entryWrite, legacyFieldName, sessionMapsFromDoc } from "./session-data.js";

export const TENANT_ID = "ares";
const SESSION_KIND = "ares-session";
const ACTIVE_SESSION_KEY = "ares_active_session";

const app = initializeApp(firebaseConfig, "ares");
const auth = getAuth(app);
const db = getFirestore(app);

const cache = { fighters: [], sessions: [] };
let offline = false;
let offlineActiveId = "";

export function isOffline() {
  return offline;
}

/** Elenco e sessões só na memória. Não grava Firestore nem a sessão ativa do navegador. */
export function seedMemory({ fighters = [], sessions = [], activeId = "" } = {}) {
  offline = true;
  offlineActiveId = activeId || "";
  cache.fighters = fighters.map((f) => ({ ...f }));
  cache.sessions = sessions.map((s) => ({
    ...s,
    pre: { ...(s.pre || {}) },
    post: { ...(s.post || {}) }
  }));
  sortSessions();
}

const rosterRef = () => doc(db, "tenants", TENANT_ID, "roster", "fighters");
const sessionsCol = () => collection(db, "tenants", TENANT_ID, "trainingExports");
const sessionRef = (id) => doc(db, "tenants", TENANT_ID, "trainingExports", id);

export function uid(prefix) {
  return prefix + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function todayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ---------- Auth ---------- */

export function watchAuth(cb) {
  return onAuthStateChanged(auth, cb);
}

export function login(email, password) {
  return signInWithEmailAndPassword(auth, email, password);
}

export function logout() {
  return signOut(auth);
}

/** Só entra quem tem perfil do tenant Ares (ou admin, que as regras já autorizam em qualquer tenant). */
export async function loadProfile(user) {
  const snap = await getDoc(doc(db, "users", user.uid));
  if (!snap.exists()) throw new Error("Conta sem perfil configurado (users/" + user.uid + ").");
  const data = snap.data() || {};
  if (data.tenantId !== TENANT_ID && data.role !== "admin") {
    throw new Error("Esta conta não pertence ao Ares. Use o painel do seu clube.");
  }
  return { uid: user.uid, email: user.email || data.email, role: data.role || "staff" };
}

/* ---------- Leitura ---------- */

export async function loadAll() {
  const [rosterSnap, sessionsSnap] = await Promise.all([
    getDoc(rosterRef()),
    getDocs(query(sessionsCol(), where("kind", "==", SESSION_KIND)))
  ]);
  const roster = rosterSnap.exists() ? rosterSnap.data() : {};
  cache.fighters = Array.isArray(roster.fighters) ? roster.fighters : [];
  cache.sessions = [];
  sessionsSnap.forEach((d) => {
    const s = d.data() || {};
    const maps = sessionMapsFromDoc(s);
    cache.sessions.push({
      id: d.id,
      date: s.date || "",
      title: s.title || "",
      createdAt: s.createdAt || "",
      pre: maps.pre,
      post: maps.post
    });
  });
  sortSessions();
}

function sortSessions() {
  cache.sessions.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
}

export const fighters = (includeArchived = false) =>
  cache.fighters.filter((f) => includeArchived || !f.archived).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
export const fighter = (id) => cache.fighters.find((f) => f.id === id) || null;
export const sessions = () => cache.sessions;
export const session = (id) => cache.sessions.find((s) => s.id === id) || null;

/* ---------- Lutadores ---------- */

async function persistRoster() {
  if (offline) return;
  await setDoc(rosterRef(), { fighters: cache.fighters, updatedAt: serverTimestamp() }, { merge: true });
}

export async function upsertFighter(data) {
  let saved;
  const idx = cache.fighters.findIndex((f) => f.id === data.id);
  if (idx >= 0) {
    cache.fighters[idx] = { ...cache.fighters[idx], ...data };
    saved = cache.fighters[idx];
  } else {
    saved = { ...data, id: data.id || uid("f"), createdAt: new Date().toISOString() };
    cache.fighters.push(saved);
  }
  await persistRoster();
  return saved;
}

/** Arquiva em vez de apagar: o histórico das sessões continua ligado ao lutador. */
export async function archiveFighter(id) {
  const f = fighter(id);
  if (!f) return;
  f.archived = true;
  await persistRoster();
}

/** Tira o lutador do elenco. Os check-ins já gravados nas sessões ficam no documento. */
export async function deleteFighter(id) {
  const next = cache.fighters.filter((f) => f.id !== id);
  if (next.length === cache.fighters.length) return;
  cache.fighters = next;
  await persistRoster();
}

/* ---------- Sessões ---------- */

export async function createSession({ date, title }) {
  const s = {
    id: uid("ares_" + date),
    date,
    title: title || "",
    createdAt: new Date().toISOString(),
    pre: {},
    post: {}
  };
  if (!offline) {
    await setDoc(sessionRef(s.id), {
      kind: SESSION_KIND,
      date: s.date,
      title: s.title,
      createdAt: s.createdAt,
      pre: {},
      post: {},
      updatedAt: serverTimestamp()
    });
  }
  cache.sessions.push(s);
  sortSessions();
  setActiveSessionId(s.id);
  return s;
}

export async function deleteSession(id) {
  if (!offline) await deleteDoc(sessionRef(id));
  cache.sessions = cache.sessions.filter((s) => s.id !== id);
  if (getActiveSessionId() === id) {
    if (offline) offlineActiveId = "";
    else localStorage.removeItem(ACTIVE_SESSION_KEY);
  }
}

export function getActiveSessionId() {
  if (offline) return offlineActiveId;
  return localStorage.getItem(ACTIVE_SESSION_KEY) || "";
}

export function setActiveSessionId(id) {
  if (offline) {
    offlineActiveId = id || "";
    return;
  }
  localStorage.setItem(ACTIVE_SESSION_KEY, id);
}

/** Sessão escolhida pelo treinador; senão a mais recente de hoje. */
export function activeSession() {
  const chosen = session(getActiveSessionId());
  if (chosen) return chosen;
  return cache.sessions.find((s) => s.date === todayStr()) || null;
}

export async function ensureActiveSession() {
  return activeSession() || createSession({ date: todayStr(), title: "" });
}

/** Grava só este lutador, em mapa aninhado, sem apagar o check-in dos outros. */
export async function saveEntry(sessionId, mode, fighterId, data) {
  const s = session(sessionId);
  if (!s) throw new Error("Sessão não encontrada.");
  const patch = entryWrite(mode, fighterId, data);
  if (!offline) {
    await setDoc(sessionRef(sessionId), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
    await updateDoc(sessionRef(sessionId), new FieldPath(legacyFieldName(mode, fighterId)), deleteField());
  }
  s[mode][fighterId] = data;
}

export async function removeEntry(sessionId, mode, fighterId) {
  const s = session(sessionId);
  if (!s) return;
  if (!offline) {
    await updateDoc(
      sessionRef(sessionId),
      new FieldPath(mode, fighterId),
      deleteField(),
      new FieldPath(legacyFieldName(mode, fighterId)),
      deleteField()
    );
  }
  delete s[mode][fighterId];
}

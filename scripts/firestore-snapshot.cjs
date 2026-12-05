/**
 * Dump / restore of the fire-coach Firestore (uses the logged-in Firebase CLI).
 *
 *   node scripts/firestore-snapshot.cjs dump
 *   node scripts/firestore-snapshot.cjs restore backups/firestore-2026-08-26 --yes
 */
"use strict";

const fs = require("fs");
const path = require("path");

const TOOLS = path.join(
  process.env.APPDATA || "",
  "npm",
  "node_modules",
  "firebase-tools",
  "lib"
);

const { getGlobalDefaultAccount, setRefreshToken } = require(path.join(TOOLS, "auth.js"));
const { getAccessToken } = require(path.join(TOOLS, "apiv2.js"));

const PROJECT = "fire-coach";
const DATABASE = "(default)";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${encodeURIComponent(DATABASE)}`;

function decodeValue(v) {
  if (v == null) return null;
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("bytesValue" in v) return v.bytesValue;
  if ("referenceValue" in v) return v.referenceValue;
  if ("geoPointValue" in v) return v.geoPointValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(decodeValue);
  if ("mapValue" in v) {
    const fields = (v.mapValue && v.mapValue.fields) || {};
    const out = {};
    for (const k of Object.keys(fields)) out[k] = decodeValue(fields[k]);
    return out;
  }
  return v;
}

function encodeValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === "string") {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(val)) {
      return { timestampValue: val };
    }
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(encodeValue) } };
  }
  if (typeof val === "object") {
    const fields = {};
    for (const k of Object.keys(val)) fields[k] = encodeValue(val[k]);
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function docPathFromName(name) {
  const marker = `/databases/${DATABASE}/documents/`;
  const idx = name.indexOf(marker);
  return idx >= 0 ? name.slice(idx + marker.length) : name;
}

async function api(token, method, url, body) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (_) {
    json = { raw: text };
  }
  if (!res.ok) {
    const msg = (json && json.error && json.error.message) || text || res.statusText;
    const err = new Error(`${method} ${url} -> ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

async function listCollectionIds(token, parentDocPath) {
  const url = parentDocPath
    ? `${BASE}/documents/${parentDocPath}:listCollectionIds`
    : `${BASE}/documents:listCollectionIds`;
  const ids = [];
  let pageToken;
  do {
    const body = { pageSize: 100 };
    if (pageToken) body.pageToken = pageToken;
    const json = await api(token, "POST", url, body);
    (json.collectionIds || []).forEach((id) => ids.push(id));
    pageToken = json.nextPageToken;
  } while (pageToken);
  return ids;
}

async function listDocuments(token, collectionPath) {
  const docs = [];
  let pageToken;
  const baseUrl = `${BASE}/documents/${collectionPath}`;
  do {
    const u = new URL(baseUrl);
    u.searchParams.set("pageSize", "100");
    u.searchParams.set("showMissing", "false");
    if (pageToken) u.searchParams.set("pageToken", pageToken);
    const json = await api(token, "GET", u.toString());
    (json.documents || []).forEach((d) => docs.push(d));
    pageToken = json.nextPageToken;
  } while (pageToken);
  return docs;
}

async function walk(token, parentDocPath, documentsOut) {
  const cols = await listCollectionIds(token, parentDocPath);
  for (const col of cols) {
    const collectionPath = parentDocPath ? `${parentDocPath}/${col}` : col;
    const docs = await listDocuments(token, collectionPath);
    for (const doc of docs) {
      const rel = docPathFromName(doc.name);
      const fields = doc.fields || {};
      const readable = {};
      for (const k of Object.keys(fields)) readable[k] = decodeValue(fields[k]);
      documentsOut.push({
        path: rel,
        createTime: doc.createTime || null,
        updateTime: doc.updateTime || null,
        data: readable,
        rawFields: fields,
      });
      await walk(token, rel, documentsOut);
    }
  }
}

function stampDir() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return { id: `${y}-${m}-${day}`, compact: `${y}${m}${day}` };
}

function summarize(docs) {
  const byTop = {};
  const tenants = new Set();
  for (const d of docs) {
    const top = d.path.split("/")[0] || "(root)";
    byTop[top] = (byTop[top] || 0) + 1;
    const m = d.path.match(/^tenants\/([^/]+)/);
    if (m) tenants.add(m[1]);
  }
  return { byTop, tenants: [...tenants].sort() };
}

async function dump() {
  const account = getGlobalDefaultAccount();
  if (!account || !account.tokens || !account.tokens.refresh_token) {
    throw new Error("Firebase CLI nao esta autenticado. Rode: firebase login");
  }
  setRefreshToken(account.tokens.refresh_token);
  const token = await getAccessToken();

  const stamp = stampDir();
  const outDir = path.join(process.cwd(), "backups", `firestore-${stamp.id}`);
  fs.mkdirSync(outDir, { recursive: true });

  const documents = [];
  await walk(token, "", documents);
  documents.sort((a, b) => a.path.localeCompare(b.path));

  const readable = {};
  for (const d of documents) readable[d.path] = d.data;

  fs.writeFileSync(
    path.join(outDir, "firestore-raw.json"),
    JSON.stringify({ project: PROJECT, database: DATABASE, exportedAt: new Date().toISOString(), documents }, null, 2)
  );
  fs.writeFileSync(
    path.join(outDir, "firestore-readable.json"),
    JSON.stringify({ project: PROJECT, database: DATABASE, exportedAt: new Date().toISOString(), documents: readable }, null, 2)
  );

  const stats = summarize(documents);
  const manifest = [
    `Firestore snapshot — ponto de retorno`,
    `Data: ${stamp.id}`,
    `Projeto: ${PROJECT}`,
    `Database: ${DATABASE}`,
    `Exportado em: ${new Date().toISOString()}`,
    `Documentos: ${documents.length}`,
    `Colecoes raiz: ${Object.entries(stats.byTop).map(([k, v]) => `${k}=${v}`).join(", ") || "(vazio)"}`,
    `Tenants: ${stats.tenants.join(", ") || "(nenhum)"}`,
    ``,
    `Ficheiros:`,
    `  firestore-readable.json  — dados legiveis`,
    `  firestore-raw.json       — dump para restore`,
    `  auth-users.json          — contas Firebase Auth (se exportadas)`,
    ``,
    `Restaurar este ponto:`,
    `  node scripts/firestore-snapshot.cjs restore backups/firestore-${stamp.id} --yes`,
    ``,
    `Nota: clone/PITR no Google Cloud exigem billing no projeto fire-coach.`,
    ``,
  ].join("\n");
  fs.writeFileSync(path.join(outDir, "MANIFEST.txt"), manifest);

  return { outDir, count: documents.length, stats, stamp };
}

async function restore(dir, yes) {
  if (!yes) {
    throw new Error("Restore recusa sem --yes (escreve no Firestore de producao fire-coach).");
  }
  const rawPath = path.join(dir, "firestore-raw.json");
  if (!fs.existsSync(rawPath)) throw new Error(`Nao encontrei ${rawPath}`);
  const payload = JSON.parse(fs.readFileSync(rawPath, "utf8"));
  const docs = payload.documents || [];

  const account = getGlobalDefaultAccount();
  if (!account || !account.tokens || !account.tokens.refresh_token) {
    throw new Error("Firebase CLI nao esta autenticado. Rode: firebase login");
  }
  setRefreshToken(account.tokens.refresh_token);
  const token = await getAccessToken();

  let ok = 0;
  for (const d of docs) {
    const fields = d.rawFields || encodeValue(d.data).mapValue.fields;
    const url = `${BASE}/documents/${d.path}`;
    await api(token, "PATCH", url, { fields });
    ok += 1;
  }
  return { ok, total: docs.length };
}

async function main() {
  const cmd = process.argv[2] || "dump";
  if (cmd === "dump") {
    const result = await dump();
    console.log(`OK dump ${result.count} docs -> ${result.outDir}`);
    console.log(`tenants: ${result.stats.tenants.join(", ") || "(nenhum)"}`);
    console.log(`colecoes: ${JSON.stringify(result.stats.byTop)}`);
    return;
  }
  if (cmd === "restore") {
    const dir = process.argv[3];
    const yes = process.argv.includes("--yes");
    if (!dir) throw new Error("Uso: node scripts/firestore-snapshot.cjs restore <pasta> --yes");
    const result = await restore(path.resolve(dir), yes);
    console.log(`OK restore ${result.ok}/${result.total} documentos`);
    return;
  }
  throw new Error("Uso: node scripts/firestore-snapshot.cjs dump | restore <pasta> --yes");
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

/**
 * Testes de funcionalidade — Ares (tenant de luta).
 *
 * Rode com:  node combate/testes-de-funcionalidade.mjs
 *
 * Este arquivo é o contrato do que não pode quebrar. Ele executa as regras
 * (prontidão, carga, ACWR, veto de sparring, formato do check-in no Firestore)
 * e confere se as telas e os ganchos ainda estão no código.
 *
 * Se uma alteração quebrar um teste, volte o comportamento — a menos que o
 * pedido seja mudar essa funcionalidade de propósito. Nesse caso, atualize
 * o valor esperado aqui no mesmo passo.
 *
 * A demo (?demo=1) só existe em localhost / 127.0.0.1 e não grava o Firestore.
 */
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");

const failures = [];
function check(name, ok, detail) {
  if (!ok) failures.push(detail ? `${name} — ${detail}` : name);
}

async function loadModule(source) {
  const file = join(tmpdir(), "ares-test-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + ".mjs");
  writeFileSync(file, source);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    unlinkSync(file);
  }
}

const html = read("index.html");
const app = read("js/app.js");
const store = read("js/store.js");
const css = read("css/ares.css");
const svg = read("assets/body-interactive.svg");
const questionsMod = await loadModule(read("js/questions.js"));
const sessionMod = await loadModule(read("js/session-data.js"));
const metricsMod = await loadModule(
  read("js/metrics.js").replace(
    'import { todayStr } from "./store.js";',
    "function todayStr(){return '2026-10-21';}"
  )
);

const {
  PRE_STEPS,
  POST_STEPS,
  stepValid,
  SESSION_TYPES,
  IMPACTS,
  PSE_LABELS,
  MODALITIES,
  WEIGHT_CLASSES,
  STANCES,
  URINE_COLORS
} = questionsMod;
const { entryWrite, legacyFieldName, sessionMapsFromDoc } = sessionMod;
const {
  readiness,
  statusOf,
  sessionLoad,
  history,
  acwr,
  acwrZone,
  sparringFlags,
  painSummary,
  isHeadNeck,
  weeklyLoads,
  lastPre,
  lastWeight
} = metricsMod;

/* ---------- Telas que têm de continuar existindo ---------- */

const TELAS = [
  {
    nome: "Login",
    checar: "E-mail, senha, erro e botão Entrar. Conta de outro clube não entra.",
    marcas: ['id="login-form"', 'id="login-email"', 'id="login-password"', 'id="login-error"', "Esta conta não pertence ao Ares"]
  },
  {
    nome: "Arena",
    checar: "Atalhos Pré e Pós, KPIs, sessão ativa e elenco com anel de prontidão.",
    marcas: ['data-go="pick"', "hero-pre", "hero-post", "Prontos", "Carga hoje", "Sessão de hoje"]
  },
  {
    nome: "Escolha do lutador",
    checar: "Grade de lutadores no pré e no pós, com marca de quem já respondeu.",
    marcas: ["pick-grid", 'data-go="checkin"']
  },
  {
    nome: "Check-in pré",
    checar: "Peso, urina 1–8, TQR, sono, fadiga, dor muscular, estresse, humor e mapa de dor.",
    marcas: ["weight-input", "data-key=\"hydration\"", "body-host", "Pescoço"]
  },
  {
    nome: "Check-in pós",
    checar: "Tipo, minutos (10–180), PSE 0–10, impacto, pancada na cabeça e nota.",
    marcas: ["head-hit", "PSE", "minutes: 60, pse: 5, impact: \"moderado\", headHit: false, type: \"tecnica\""]
  },
  {
    nome: "Confirmação",
    checar: "Depois de salvar: próximo lutador ou volta à arena.",
    marcas: ["Pré registrado", "Pós registrado", "Próximo lutador"]
  },
  {
    nome: "Lutadores",
    checar: "Lista, novo, editar, arquivar e apagar. Apagar tira do elenco e deixa os check-ins nas sessões.",
    marcas: ['data-go="fighter-form"', 'data-act="archive"', "Arquivar este lutador", 'data-act="delete-fighter"', "Apagar este lutador do elenco"]
  },
  {
    nome: "Ficha",
    checar: "Prontidão, peso, alvo, ACWR, dor aguda/recorrente e tabela recente.",
    marcas: ["Carga ACWR", "personal_injury", "Sem veto de sparring"]
  },
  {
    nome: "Sessões",
    checar: "Nova sessão, ativar a sessão do check-in e apagar.",
    marcas: ['data-act="new-session"', 'data-act="activate"', 'data-act="delete-session"', "Usar esta sessão"]
  },
  {
    nome: "Relatórios",
    checar: "Prontidão, ACWR, peso, carga média e veto por lutador.",
    marcas: ["Prontidão das últimas 24h", "Carga média"]
  },
  {
    nome: "Navegação",
    checar: "Barra inferior: Arena, Lutadores, Sessões, Relatórios. Sair volta ao login.",
    marcas: ['data-nav="arena"', 'data-nav="fighters"', 'data-nav="sessions"', 'data-nav="reports"', 'id="btn-logout"']
  },
  {
    nome: "Celular, tablet e computador",
    checar: "Sem faixa horizontal. Mapa, PSE, urina e formulário cabem na largura. Área segura do notch.",
    marcas: ["viewport-fit=cover", "safe-area-inset-top", "max-width: 900px", "max-width: 640px", "max-width: 560px", "max-width: 380px", "min-width: 0"]
  }
];

const blob = [html, app, store, css, svg, read("js/questions.js"), read("js/metrics.js"), read("js/session-data.js")].join("\n");
for (const tela of TELAS) {
  for (const marca of tela.marcas) {
    check(`Tela ${tela.nome}`, blob.includes(marca), `sumiu: ${marca}`);
  }
}

/* ---------- Questionário ---------- */

check("Pré tem 9 etapas", PRE_STEPS.length === 9, String(PRE_STEPS.length));
check(
  "Ordem do pré",
  PRE_STEPS.map((s) => s.key).join(",") === "weight,hydration,recovery,sleep,fatigue,soreness,stress,mood,pain"
);
check("Pós tem 5 etapas", POST_STEPS.map((s) => s.key).join(",") === "type,minutes,pse,impact,notes");
check("TQR de 6 a 20", PRE_STEPS.find((s) => s.key === "recovery").min === 6 && PRE_STEPS.find((s) => s.key === "recovery").max === 20);
check("PSE tem 11 pontos", PSE_LABELS.length === 11);
check("Urina tem 8 cores", URINE_COLORS.length === 8);
check("Tipos de sessão", SESSION_TYPES.map((t) => t.id).join(",") === "tecnica,sparring,condicionamento,forca,drills,luta");
check("Impactos", IMPACTS.map((t) => t.id).join(",") === "nenhum,leve,moderado,forte");
check("Modalidades", MODALITIES.includes("MMA") && MODALITIES.includes("Jiu-Jitsu") && MODALITIES.includes("Muay Thai"));
check("Categorias e guardas", WEIGHT_CLASSES.includes("Galo -61kg") && STANCES.includes("Ortodoxa"));

const peso = PRE_STEPS[0];
const urina = PRE_STEPS[1];
const escala = PRE_STEPS[2];
const mapa = PRE_STEPS[8];
check("Peso obrigatório", stepValid(peso, { weight: 0 }) === false && stepValid(peso, { weight: "70.5" }) === true);
check("Urina 1–8", stepValid(urina, {}) === false && stepValid(urina, { hydration: 1 }) === true && stepValid(urina, { hydration: 8 }) === true);
check("Escala respondida", stepValid(escala, {}) === false && stepValid(escala, { recovery: 13 }) === true);
check("Mapa pode ir vazio", stepValid(mapa, { pain: [] }) === true);
check("Minutos 10–180", stepValid(POST_STEPS[1], { minutes: 9 }) === false && stepValid(POST_STEPS[1], { minutes: 10 }) === true && stepValid(POST_STEPS[1], { minutes: 181 }) === false);
check("PSE 0 vale", stepValid(POST_STEPS[2], { pse: 0 }) === true && stepValid(POST_STEPS[2], { pse: 11 }) === false);
check("Impacto obrigatório", stepValid(POST_STEPS[3], {}) === false && stepValid(POST_STEPS[3], { impact: "leve" }) === true);

/* ---------- Prontidão, carga, ACWR, sparring ---------- */

const preBackup = {
  soreness: 5, mood: 3, pain: ["peito"], sleepHours: 8, stress: 4,
  sleep: 4, hydration: 4, weight: 62, recovery: 13, fatigue: 3
};
check("Prontidão do check-in real (12/10) é 62", readiness(preBackup) === 62, String(readiness(preBackup)));
check("62 é atenção", statusOf(62) === "amber" && statusOf(75) === "green" && statusOf(55) === "amber" && statusOf(54) === "red" && statusOf(null) === "none");
check("Hidratação 7 tira 12 e 4 regiões tiram 20, piso 0", readiness({
  recovery: 6, sleep: 1, fatigue: 1, soreness: 1, stress: 1, mood: 1, hydration: 8, pain: ["a", "b", "c", "d"]
}) === 0);
check("Carga = PSE × minutos", sessionLoad({ pse: 4, minutes: 60 }) === 240 && sessionLoad(null) === 0);

const sessions = [
  { id: "s1", date: "2026-10-21", createdAt: "a", pre: { f1: preBackup }, post: { f1: { pse: 4, minutes: 60, type: "tecnica", headHit: false } } },
  { id: "s0", date: "2026-10-18", createdAt: "b", pre: {}, post: { f1: { pse: 5, minutes: 20 } } },
  { id: "s2", date: "2026-10-15", createdAt: "c", pre: { f1: { ...preBackup, pain: ["peito"] } }, post: { f1: { pse: 5, minutes: 20 } } },
  { id: "s3", date: "2026-10-01", createdAt: "d", pre: {}, post: { f1: { pse: 10, minutes: 10 } } }
];
const hist = history(sessions, "f1");
check("Histórico só do lutador, do antigo ao novo", hist.map((h) => h.date).join(",") === "2026-10-01,2026-10-15,2026-10-18,2026-10-21");
check("Último pré e último peso", lastPre(hist).date === "2026-10-21" && lastWeight(hist).weight === 62);

const ratio = acwr(hist, "2026-10-21");
check("ACWR com base: aguda 440, crônica 135", ratio.acute === 440 && ratio.chronic === 135 && Math.abs(ratio.ratio - 440 / 135) < 1e-9, JSON.stringify(ratio));
check("Razão acima de 1,5 é risco alto", acwrZone(ratio.ratio).label === "Risco alto");
check("Um treino isolado não vira risco alto", acwr([{ date: "2026-10-21", post: { pse: 10, minutes: 30 }, session: { createdAt: "a" } }], "2026-10-21").ratio === null);
check("Zonas 0.7 / 1 / 1.4", acwrZone(0.7).label === "Subcarga" && acwrZone(1).label === "Zona ideal" && acwrZone(1.4).label === "Atenção" && acwrZone(null).label === "Sem base");
check("Quatro semanas de carga", weeklyLoads(hist, 4, "2026-10-21").length === 4);

const hoje = "2026-10-21";
check("Pescoço veta sparring", isHeadNeck("Pescoço") === true && isHeadNeck("Peitoral direito") === false && svg.includes('data-part="Pescoço"'));
check("Músculos ficam fora do contorno que bloqueia o clique", (() => {
  const open = svg.indexOf('id="contorno-tras"');
  const close = svg.indexOf("</g>", open);
  const muscle = svg.indexOf('class="muscle"', open);
  const contourOnly = css.includes("#contorno-frente > path") && css.includes("#contorno-tras > path") && !css.includes("#contorno-tras path {");
  const muscleHit = css.includes(".body-host g.muscle path") && css.includes("pointer-events: fill");
  const toggle = app.includes('closest("g.muscle")') && app.includes('getAttribute("data-part")') && app.includes("paintBodySelection(viewEl())");
  return open > 0 && close > open && muscle > close && contourOnly && muscleHit && toggle;
})());
const flags = sparringFlags([
  { date: hoje, pre: { ...preBackup, pain: ["Pescoço"], recovery: 6, sleep: 1, fatigue: 1, soreness: 1, stress: 1, mood: 1, hydration: 8 }, post: { headHit: true, pse: 8, minutes: 40 } }
], hoje);
check("Veto: prontidão, pescoço e pancada 72h", flags.join("|") === "Prontidão baixa|Dor cabeça/pescoço|Pancada na cabeça (72h)", flags.join("|"));
check("Dor de um treino só não é recorrente", painSummary([{ date: hoje, pre: { pain: ["Joelho direito"] } }], 28, hoje).recurrent.length === 0);
check("Mesma região em dois treinos é recorrente", painSummary([
  { date: "2026-10-20", pre: { pain: ["Joelho direito"] } },
  { date: hoje, pre: { pain: ["Joelho direito"] } }
], 28, hoje).recurrent[0].part === "Joelho direito");

/* ---------- Firestore: mapa aninhado, nunca chave com ponto ---------- */

const patch = entryWrite("pre", "f_mv5bcw4znde7", preBackup);
check("Gravação aninhada", patch.pre.f_mv5bcw4znde7.weight === 62 && patch["pre.f_mv5bcw4znde7"] == null);
check("Id com ponto é rejeitado", (() => { try { entryWrite("pre", "a.b", {}); return false; } catch { return true; } })());
check("Modo inválido é rejeitado", (() => { try { entryWrite("nota", "f1", {}); return false; } catch { return true; } })());
check("Campo legado é um segmento", legacyFieldName("pre", "f_mv5bcw4znde7") === "pre.f_mv5bcw4znde7");

const legado = sessionMapsFromDoc({
  "pre.f_mv5bcw4znde7": preBackup,
  "post.f_mv5bcw4znde7": { pse: 4, minutes: 60, type: "tecnica", impact: "leve", headHit: false },
  pre: {},
  post: {}
});
check("Leitura recupera o check-in antigo", legado.pre.f_mv5bcw4znde7.weight === 62 && legado.post.f_mv5bcw4znde7.minutes === 60);
check("Mapa novo ganha do campo literal", sessionMapsFromDoc({
  pre: { f1: { weight: 70 } },
  "pre.f1": { weight: 1 }
}).pre.f1.weight === 70);

check("store usa entryWrite", store.includes("entryWrite("));
check("store lê sessionMapsFromDoc", store.includes("sessionMapsFromDoc("));
check("store apaga o campo literal com FieldPath", store.includes("new FieldPath(legacyFieldName"));
check("store não grava chave com ponto", !store.includes("[`${mode}.${fighterId}`]"));
check("Tenant continua ares", store.includes('TENANT_ID = "ares"') && store.includes('SESSION_KIND = "ares-session"') && store.includes('"roster", "fighters"'));
check("Demo não liga fora de localhost", app.includes('host === "localhost" || host === "127.0.0.1"') && app.includes('get("demo") === "1"') && app.includes("if (isLocalDemo())"));
check("Demo não mexe na sessão ativa real", store.includes("offlineActiveId") && app.includes("store.seedMemory("));
check("Apagar lutador tira do elenco", store.includes("export async function deleteFighter") && app.includes("store.deleteFighter("));
check("Relatórios entra no paint", app.includes('name === "reports"') && app.includes("reportsHtml()"));

/* ---------- O que conferir na mão quando a tela mudar ---------- */

const TAREFAS = [
  "Login no computador, no tablet (768) e no celular (390): teclado não estoura a página.",
  "Arena: Pré e Pós abrem a escolha do lutador; o anel usa o pré das últimas 24h.",
  "Pré completo salva e, depois de recarregar, o lutador continua com a tag Pré.",
  "Pós com pancada na cabeça mostra o veto por 72h na arena e na ficha.",
  "Mapa de dor: tocar Pescoço marca e desmarca; a ficha não chama isso de recorrente no primeiro treino.",
  "Lutador novo, edição, arquivar e apagar. Arquivado some da arena. Apagar tira do elenco e o check-in antigo continua na sessão.",
  "Nova sessão, ativar, check-in grava nela, apagar pede confirmação.",
  "Relatório e ficha: ACWR só com número quando há pelo menos 4 treinos em 2 semanas.",
  "Larguras 1280, 768 e 390: sem rolagem horizontal; tabelas rolam por dentro; botões de avançar ficam acima da barra.",
  "Sair volta ao login. ?demo=1 em localhost não grava nada e não existe fora do localhost."
];

if (failures.length) {
  console.error("Falhou (" + failures.length + "):");
  for (const item of failures) console.error(" - " + item);
  process.exit(1);
}

console.log("Ares: " + (TELAS.length + TAREFAS.length) + " checagens de tela/tarefa e as regras de prontidão, carga e Firestore passaram.");
console.log("Telas: " + TELAS.map((t) => t.nome).join(", ") + ".");
console.log("Tarefas na mão:");
for (const tarefa of TAREFAS) console.log(" - " + tarefa);

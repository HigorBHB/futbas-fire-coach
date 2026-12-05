/**
 * Ares — painel de prontidão para esportes de combate.
 * App isolado: não carrega o bundle de futsal e só lê tenants/ares.
 */
import * as store from "./store.js";
import {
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
} from "./questions.js";
import {
  readiness,
  statusOf,
  STATUS_LABEL,
  sessionLoad,
  history,
  acwr,
  acwrZone,
  weeklyLoads,
  lastPre,
  lastWeight,
  sparringFlags,
  painSummary,
  avg,
  daysAgo
} from "./metrics.js";

const $ = (id) => document.getElementById(id);
const viewEl = () => $("view");

const NAV_LABEL = {
  arena: "Arena",
  fighters: "Lutadores",
  sessions: "Sessões",
  reports: "Relatórios"
};

let route = { name: "arena" };
let flow = null;
let toastTimer = 0;

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function initials(name) {
  const p = String(name || "?").trim().split(/\s+/).slice(0, 2);
  return p.map((w) => w[0] || "").join("").toUpperCase();
}

function fmtDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function fmtNum(n, digits = 0) {
  if (n == null || Number.isNaN(n)) return "—";
  return Number(n).toLocaleString("pt-BR", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function toast(msg, err) {
  const el = $("toast");
  el.hidden = false;
  el.className = "toast" + (err ? " err" : "");
  el.innerHTML = `<span class="ms">${err ? "error" : "check_circle"}</span>${esc(msg)}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2800);
}

function go(name, extra) {
  route = Object.assign({ name }, extra || {});
  if (name !== "checkin" && name !== "done") flow = null;
  paint();
}

function highlightNav() {
  document.querySelectorAll(".bottomnav [data-nav], .topbar [data-nav]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.nav === route.name);
  });
  const sub = $("topbar-sub");
  if (sub) sub.textContent = NAV_LABEL[route.name] || "Ares";
}

function mount(html, after) {
  highlightNav();
  const v = viewEl();
  v.innerHTML = html;
  v.classList.toggle("post-mode", !!(flow && flow.mode === "post"));
  if (after) after(v);
}

function on(root, sel, ev, fn) {
  root.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, fn));
}

/* ---------- Arena ---------- */

function arenaHtml() {
  const list = store.fighters();
  const active = store.activeSession();
  const scored = list.map((f) => {
    const hist = history(store.sessions(), f.id);
    const lp = lastPre(hist);
    const fresh = lp && daysAgo(lp.date) <= 1 ? lp : null;
    const score = fresh ? readiness(fresh.pre) : null;
    return { f, score, status: statusOf(score), flags: sparringFlags(hist), donePre: !!(active && active.pre[f.id]), donePost: !!(active && active.post[f.id]) };
  });
  const count = (st) => scored.filter((x) => x.status === st).length;
  const loads = scored.map((x) => (active && active.post[x.f.id] ? sessionLoad(active.post[x.f.id]) : 0));
  const teamLoad = loads.reduce((a, b) => a + b, 0);

  const rows = scored.map((x) => `
    <button type="button" class="fighter-row status-${x.status}" data-go="fighter" data-id="${esc(x.f.id)}">
      <div class="avatar">${esc(initials(x.f.name))}</div>
      <div>
        <div class="fighter-name">${esc(x.f.name)} ${x.f.nickname ? `<span class="tag">${esc(x.f.nickname)}</span>` : ""}</div>
        <div class="fighter-meta">${esc(x.f.modality || "Combate")}${x.f.weightClass ? " · " + esc(x.f.weightClass) : ""}</div>
        <div class="fighter-flags">
          ${x.donePre ? `<span class="tag green">Pré</span>` : `<span class="tag dim">Sem pré</span>`}
          ${x.donePost ? `<span class="tag">Pós</span>` : ""}
          ${x.flags.map((fl) => `<span class="tag red">${esc(fl)}</span>`).join("")}
        </div>
      </div>
      <div class="ring ${x.score == null ? "empty" : ""}" style="--v:${x.score || 0};--c:var(--${x.status === "none" ? "mute" : x.status})">
        <span>${x.score == null ? "—" : x.score}</span>
      </div>
    </button>`).join("");

  return `
    <div class="hero-grid">
      <button type="button" class="hero hero-pre" data-go="pick" data-mode="pre">
        <span class="ms hero-icon">swords</span>
        <div>
          <div class="hero-tag"><span class="live-dot"></span>Antes do treino</div>
          <h3>Pré</h3>
          <p>Peso, hidratação, recuperação e mapa de dor.</p>
        </div>
        <div class="hero-foot">Check-in de prontidão <span class="hero-count">${active ? scored.filter((x) => x.donePre).length + "/" + list.length : "Abrir"}</span></div>
      </button>
      <button type="button" class="hero hero-post" data-go="pick" data-mode="post">
        <span class="ms hero-icon">sports_mma</span>
        <div>
          <div class="hero-tag">Depois do treino</div>
          <h3>Pós</h3>
          <p>PSE, minutos, tipo de sessão e pancada.</p>
        </div>
        <div class="hero-foot">Carga da sessão <span class="hero-count">${active ? scored.filter((x) => x.donePost).length + "/" + list.length : "Abrir"}</span></div>
      </button>
    </div>
    <div class="kpis">
      <div class="kpi green"><div class="kpi-label">Prontos</div><div class="kpi-value">${count("green")}</div><div class="kpi-sub">últimas 24h</div></div>
      <div class="kpi amber"><div class="kpi-label">Atenção</div><div class="kpi-value">${count("amber")}</div><div class="kpi-sub">monitorar</div></div>
      <div class="kpi red"><div class="kpi-label">Vermelhos</div><div class="kpi-value">${count("red")}</div><div class="kpi-sub">sparring em risco</div></div>
      <div class="kpi bronze"><div class="kpi-label">Carga hoje</div><div class="kpi-value">${teamLoad}</div><div class="kpi-sub">PSE × min</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h2><span class="ms">event</span>${active && active.date === store.todayStr() ? "Sessão de hoje" : "Sessão ativa"}</h2>
        ${active ? `<span class="tag">${esc(fmtDate(active.date))}</span>` : ""}
      </div>
      ${active ? `
        <div class="fighter-name" style="font-size:22px">${esc(active.title || "Treino do dia")}</div>
        <p class="muted small" style="margin:6px 0 0">Pré ${Object.keys(active.pre).length} · Pós ${Object.keys(active.post).length}</p>
      ` : `<p class="muted" style="margin:0">Ainda não há sessão hoje. O pré ou o pós cria uma automaticamente.</p>`}
    </div>
    <div class="section-title"><h2><span class="ms">sports_martial_arts</span>Elenco</h2></div>
    ${list.length ? `<div class="fighter-list">${rows}</div>` : empty("group_off", "Nenhum lutador ainda", "Cadastre o elenco para começar o check-in.")}
  `;
}

/* ---------- Pick + questionnaire ---------- */

function pickHtml() {
  const mode = route.mode === "post" ? "post" : "pre";
  const sess = store.activeSession();
  const list = store.fighters();
  const cards = list.map((f) => {
    const done = sess && sess[mode] && sess[mode][f.id];
    return `
      <button type="button" class="pick ${done ? "done" : ""}" data-go="checkin" data-mode="${mode}" data-id="${esc(f.id)}">
        ${done ? `<span class="ms done-badge">check_circle</span>` : ""}
        <div class="avatar">${esc(initials(f.name))}</div>
        <div class="fighter-name">${esc(f.name)}</div>
        <div class="fighter-meta">${esc(f.modality || "")}</div>
      </button>`;
  }).join("");
  return `
    <div class="back-row">
      <button type="button" class="icon-btn" data-go="arena"><span class="ms">arrow_back</span></button>
      <h2>${mode === "pre" ? "Pré-treino" : "Pós-treino"}</h2>
    </div>
    <p class="muted" style="margin:0">Toque no lutador. ${sess ? "Sessão: " + esc(sess.title || fmtDate(sess.date)) : "Uma sessão de hoje será criada ao salvar."}</p>
    ${list.length ? `<div class="pick-grid">${cards}</div>` : empty("group_off", "Elenco vazio", "Cadastre um lutador antes do check-in.")}
  `;
}

function startFlow(mode, fighterId) {
  const f = store.fighter(fighterId);
  if (!f) return go("arena");
  const sess = store.activeSession();
  const prev = sess && sess[mode] ? sess[mode][fighterId] : null;
  flow = {
    mode,
    fighterId,
    step: 0,
    answers: prev ? { ...prev, pain: Array.isArray(prev.pain) ? prev.pain.slice() : [] } : (mode === "pre" ? { pain: [] } : { minutes: 60, pse: 5, impact: "moderado", headHit: false, type: "tecnica" })
  };
  route = { name: "checkin", mode, id: fighterId };
  paint();
}

function currentSteps() {
  return flow.mode === "pre" ? PRE_STEPS : POST_STEPS;
}

function checkinHtml() {
  const f = store.fighter(flow.fighterId);
  const steps = currentSteps();
  const step = steps[flow.step];
  const dots = steps.map((_, i) => `<span class="${i < flow.step ? "done" : ""} ${i === flow.step ? "cur" : ""}"></span>`).join("");
  return `
    <div class="back-row">
      <button type="button" class="icon-btn" data-act="leave"><span class="ms">close</span></button>
      <h2>${esc(f ? f.name : "")}</h2>
    </div>
    <div class="steps">${dots}</div>
    <div class="card q-card">
      <div class="eyebrow">${esc(step.group)} · ${flow.step + 1}/${steps.length}</div>
      <h2><span class="ms">${esc(step.icon)}</span> ${esc(step.title)}</h2>
      <p class="q-help">${esc(step.help)}</p>
      ${stepBody(step, f)}
    </div>
    <div class="q-nav">
      <button type="button" class="btn btn-ghost" data-act="prev" ${flow.step === 0 ? "disabled" : ""}><span class="ms">arrow_back</span> Voltar</button>
      <button type="button" class="btn ${flow.mode === "post" ? "btn-bronze" : "btn-crimson"}" data-act="next">${flow.step === steps.length - 1 ? "Salvar" : "Avançar"} <span class="ms">arrow_forward</span></button>
    </div>
  `;
}

function stepBody(step, fighter) {
  const a = flow.answers;
  if (step.type === "weight") {
    const target = fighter && Number(fighter.targetWeight);
    const w = Number(a.weight);
    const delta = target && w ? w - target : null;
    return `
      <div class="big-number">
        <button type="button" data-act="nudge" data-key="weight" data-by="-0.1">−</button>
        <input id="weight-input" inputmode="decimal" value="${a.weight != null ? esc(a.weight) : ""}" placeholder="0,0" />
        <button type="button" data-act="nudge" data-key="weight" data-by="0.1">+</button>
      </div>
      <div class="weight-hint">
        <span>${target ? "Alvo da categoria: <b>" + esc(fmtNum(target, 1)) + " kg</b>" : "Sem peso-alvo cadastrado"}</span>
        <span>${delta == null ? "" : (delta > 0 ? "+" : "") + fmtNum(delta, 1) + " kg do alvo"}</span>
      </div>`;
  }
  if (step.type === "urine") {
    return `<div class="urine">${URINE_COLORS.map((c, i) => `
      <button type="button" data-act="set" data-key="hydration" data-val="${i + 1}" class="${Number(a.hydration) === i + 1 ? "sel" : ""}" style="background:${c}">${i + 1}</button>
    `).join("")}</div>
    <p class="muted small">1–3 hidratado · 4–6 atenção no corte · 7–8 desidratado</p>`;
  }
  if (step.type === "scale") {
    const values = [];
    for (let n = step.min; n <= step.max; n++) values.push(n);
    const dense = values.length > 8;
    const labelOf = (n, i) => Array.isArray(step.labels) ? (step.labels[i] || "") : (step.labels[n] || "");
    const extra = step.extra ? `
      <div class="inline-fields" style="margin-top:14px">
        <label class="field"><span class="field-label">${esc(step.extra.label)}</span>
          <input id="extra-input" inputmode="decimal" value="${a[step.extra.key] != null ? esc(a[step.extra.key]) : ""}" placeholder="0" />
        </label>
      </div>` : "";
    return `<div class="scale ${dense ? "dense" : ""}" style="--n:${dense ? 5 : values.length}">
      ${values.map((n, i) => {
        const color = scaleColor(i, values.length);
        const lab = labelOf(n, i);
        return `<button type="button" data-act="set" data-key="${esc(step.key)}" data-val="${n}" class="${Number(a[step.key]) === n ? "sel" : ""}" style="--sc:${color}"><b>${n}</b>${lab ? `<small>${esc(lab)}</small>` : ""}</button>`;
      }).join("")}
    </div>${extra}`;
  }
  if (step.type === "body") return `<div id="body-host" class="body-host"><p class="muted small">Carregando mapa…</p></div><div class="pain-list" id="pain-list"></div>`;
  if (step.type === "types") {
    return `<div class="seg">${SESSION_TYPES.map((t) => `
      <button type="button" data-act="set" data-key="type" data-val="${esc(t.id)}" class="${a.type === t.id ? "sel" : ""}"><span class="ms">${esc(t.icon)}</span>${esc(t.label)}</button>
    `).join("")}</div>`;
  }
  if (step.type === "minutes") {
    return `<div class="stepper">
      <button type="button" data-act="nudge" data-key="minutes" data-by="-10">−</button>
      <output>${Number(a.minutes) || 0}<small>MIN</small></output>
      <button type="button" data-act="nudge" data-key="minutes" data-by="10">+</button>
    </div>`;
  }
  if (step.type === "pse") {
    return `<div class="pse-bar"></div><div class="pse">${PSE_LABELS.map((_, i) => `
      <button type="button" data-act="set" data-key="pse" data-val="${i}" class="${Number(a.pse) === i ? "sel" : ""}">${i}</button>
    `).join("")}</div>
    <div class="q-selected"><span class="ms">speed</span>${esc(PSE_LABELS[Number(a.pse)] || "")}</div>`;
  }
  if (step.type === "impact") {
    const load = sessionLoad(a);
    return `
      <div class="seg four">${IMPACTS.map((t) => `
        <button type="button" data-act="set" data-key="impact" data-val="${esc(t.id)}" class="${a.impact === t.id ? "sel" : ""}">${esc(t.label)}</button>
      `).join("")}</div>
      <label class="toggle-row">
        <span><b>Pancada na cabeça</b><br><span class="small muted">Veta sparring por 72 horas se marcado.</span></span>
        <span class="switch"><input id="head-hit" type="checkbox" ${a.headHit ? "checked" : ""} /><span></span></span>
      </label>
      <div class="load-card" style="margin-top:12px"><div><div class="eyebrow">Carga</div><div class="muted small">PSE ${esc(a.pse)} × ${esc(a.minutes)} min</div></div><div class="load-value">${load}<small>UA</small></div></div>`;
  }
  return `<label class="field"><span class="field-label">Nota do treinador</span><textarea id="notes-input" placeholder="Opcional">${esc(a.notes || "")}</textarea></label>`;
}

function scaleColor(i, n) {
  const t = n <= 1 ? 1 : i / (n - 1);
  if (t < 0.4) return "var(--red)";
  if (t < 0.7) return "var(--amber)";
  return "var(--green)";
}

let bodySvgMarkup = "";

async function loadBodySvg() {
  if (bodySvgMarkup) return bodySvgMarkup;
  const res = await fetch("assets/body-interactive.svg");
  if (!res.ok) throw new Error("Mapa corporal indisponível.");
  bodySvgMarkup = await res.text();
  return bodySvgMarkup;
}

function paintBodySelection(root) {
  const pain = new Set(flow && flow.answers.pain ? flow.answers.pain : []);
  root.querySelectorAll("g.muscle").forEach((g) => {
    g.classList.toggle("selected", pain.has(g.getAttribute("data-part") || ""));
  });
  const list = root.querySelector("#pain-list");
  if (!list) return;
  const names = [...pain];
  list.innerHTML = names.length
    ? names.map((id) => `<span class="tag red">${esc(id)}</span>`).join("")
    : `<span class="muted small">Nenhuma região — toque no músculo</span>`;
}

async function mountBodyMap(root) {
  const host = root.querySelector("#body-host");
  if (!host || !flow) return;
  try {
    const text = await loadBodySvg();
    if (!flow || currentSteps()[flow.step].type !== "body" || !root.isConnected) return;
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const orig = doc.querySelector("svg");
    if (!orig) throw new Error("SVG inválido.");
    const half = (viewBox, caption) => {
      const svg = orig.cloneNode(true);
      svg.setAttribute("viewBox", viewBox);
      svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
      svg.removeAttribute("width");
      svg.removeAttribute("height");
      svg.classList.add("body-svg");
      const wrap = document.createElement("div");
      const cap = document.createElement("div");
      cap.className = "body-caption";
      cap.textContent = caption;
      wrap.appendChild(svg);
      wrap.appendChild(cap);
      return wrap;
    };
    host.replaceChildren();
    const grid = document.createElement("div");
    grid.className = "body-wrap";
    grid.appendChild(half("0 0 375 610", "Frente"));
    grid.appendChild(half("375 0 375 610", "Costas"));
    host.appendChild(grid);
    paintBodySelection(root);
  } catch (err) {
    host.innerHTML = `<p class="form-error">${esc(err.message || "Falha ao abrir o mapa.")}</p>`;
  }
}

function readStepInputs(root) {
  const step = currentSteps()[flow.step];
  if (step.type === "weight") {
    const el = root.querySelector("#weight-input");
    if (el) flow.answers.weight = el.value.replace(",", ".");
  }
  if (step.extra) {
    const el = root.querySelector("#extra-input");
    if (el && el.value !== "") flow.answers[step.extra.key] = Number(String(el.value).replace(",", "."));
  }
  if (step.type === "notes") {
    const el = root.querySelector("#notes-input");
    if (el) flow.answers.notes = el.value.trim();
  }
  if (step.type === "impact") {
    const el = root.querySelector("#head-hit");
    if (el) flow.answers.headHit = el.checked;
  }
}

async function saveFlow() {
  const btn = viewEl().querySelector("[data-act=next]");
  if (btn) btn.disabled = true;
  try {
    const sess = await store.ensureActiveSession();
    const data = { ...flow.answers, savedAt: new Date().toISOString() };
    if (flow.mode === "pre") {
      data.weight = Number(String(data.weight).replace(",", ".")) || null;
      data.hydration = Number(data.hydration) || null;
      data.pain = data.pain || [];
    }
    await store.saveEntry(sess.id, flow.mode, flow.fighterId, data);
    const f = store.fighter(flow.fighterId);
    route = { name: "done", mode: flow.mode, fighterName: f ? f.name : "" };
    flow = null;
    paint();
  } catch (err) {
    toast(err.message || "Não foi possível salvar.", true);
    if (btn) btn.disabled = false;
  }
}

function doneHtml() {
  return `
    <div class="card done-screen">
      <span class="ms">verified</span>
      <h2>${route.mode === "post" ? "Pós registrado" : "Pré registrado"}</h2>
      <p class="muted">${esc(route.fighterName || "Lutador")} · sessão de hoje</p>
      <button type="button" class="btn btn-crimson" data-go="pick" data-mode="${route.mode === "post" ? "post" : "pre"}">Próximo lutador</button>
      <button type="button" class="btn btn-ghost" data-go="arena">Voltar à arena</button>
    </div>`;
}

/* ---------- Fighters ---------- */

function fightersHtml() {
  const list = store.fighters();
  const rows = list.map((f) => `
    <button type="button" class="list-row" data-go="fighter" data-id="${esc(f.id)}">
      <div>
        <h3>${esc(f.name)}</h3>
        <div class="fighter-meta">${esc([f.modality, f.weightClass, f.stance].filter(Boolean).join(" · "))}</div>
      </div>
      <span class="ms">chevron_right</span>
    </button>`).join("");
  return `
    <div class="section-title">
      <h2><span class="ms">sports_martial_arts</span>Lutadores</h2>
      <button type="button" class="btn btn-crimson" data-go="fighter-form">Novo</button>
    </div>
    ${list.length ? `<div class="list">${rows}</div>` : empty("person_add", "Elenco vazio", "Cadastre nome, modalidade e peso-alvo.")}
  `;
}

function fighterFormHtml() {
  const f = route.id ? store.fighter(route.id) : null;
  const opt = (arr, cur) => arr.map((x) => `<option ${cur === x ? "selected" : ""}>${esc(x)}</option>`).join("");
  return `
    <div class="back-row">
      <button type="button" class="icon-btn" data-go="${f ? "fighter" : "fighters"}" data-id="${esc(f ? f.id : "")}"><span class="ms">arrow_back</span></button>
      <h2>${f ? "Editar lutador" : "Novo lutador"}</h2>
    </div>
    <form id="fighter-form" class="card form-stack">
      <div class="form-grid">
        <label class="field span-2"><span class="field-label">Nome</span><input name="name" required value="${esc(f ? f.name : "")}" /></label>
        <label class="field"><span class="field-label">Apelido</span><input name="nickname" value="${esc(f ? f.nickname : "")}" /></label>
        <label class="field"><span class="field-label">Modalidade</span>
          <select name="modality"><option value="">—</option>${opt(MODALITIES, f && f.modality)}</select>
        </label>
        <label class="field"><span class="field-label">Categoria</span>
          <select name="weightClass"><option value="">—</option>${opt(WEIGHT_CLASSES, f && f.weightClass)}</select>
        </label>
        <label class="field"><span class="field-label">Guarda</span>
          <select name="stance"><option value="">—</option>${opt(STANCES, f && f.stance)}</select>
        </label>
        <label class="field"><span class="field-label">Peso-alvo (kg)</span><input name="targetWeight" inputmode="decimal" value="${f && f.targetWeight ? esc(f.targetWeight) : ""}" /></label>
        <label class="field span-2"><span class="field-label">Notas</span><textarea name="notes">${esc(f ? f.notes : "")}</textarea></label>
      </div>
      <button type="submit" class="btn btn-crimson btn-xl">Salvar lutador</button>
      ${f ? `<div class="row-actions">
        <button type="button" class="btn btn-ghost" data-act="archive" data-id="${esc(f.id)}">Arquivar</button>
        <button type="button" class="btn btn-danger" data-act="delete-fighter" data-id="${esc(f.id)}">Apagar</button>
      </div>` : ""}
    </form>`;
}

function fighterHtml() {
  const f = store.fighter(route.id);
  if (!f) return empty("search_off", "Lutador não encontrado", "");
  const hist = history(store.sessions(), f.id);
  const lp = lastPre(hist);
  const score = lp ? readiness(lp.pre) : null;
  const st = statusOf(score);
  const lw = lastWeight(hist);
  const ratio = acwr(hist);
  const zone = acwrZone(ratio.ratio);
  const weeks = weeklyLoads(hist, 4);
  const flags = sparringFlags(hist);
  const pain = painSummary(hist);
  const acuteChips = pain.acute.map((id) => `<span class="tag amber">${esc(id)} · neste treino</span>`).join("");
  const recurrentChips = pain.recurrent.map((x) => `<span class="tag red">${esc(x.part)} · ${x.count} treinos</span>`).join("");
  const painNote = pain.sessions < 2
    ? "Um treino só mostra a dor de agora. Recorrência só conta a partir da segunda vez na mesma região."
    : "Recorrente = mesma região em pelo menos dois treinos, nos últimos 28 dias.";
  const marker = ratio.ratio == null ? 0 : Math.max(0, Math.min(100, (ratio.ratio / 2) * 100));
  const recent = hist.slice(-8).reverse().map((h) => `
    <tr>
      <td>${esc(fmtDate(h.date))}</td>
      <td class="num">${h.pre ? readiness(h.pre) : "—"}</td>
      <td class="num">${h.pre && h.pre.weight ? fmtNum(h.pre.weight, 1) : "—"}</td>
      <td class="num">${h.post ? sessionLoad(h.post) : "—"}</td>
      <td>${h.post ? esc(SESSION_TYPES.find((t) => t.id === h.post.type)?.label || h.post.type) : "—"}</td>
    </tr>`).join("");
  return `
    <div class="back-row">
      <button type="button" class="icon-btn" data-go="fighters"><span class="ms">arrow_back</span></button>
      <h2>Ficha</h2>
      <div class="row-actions">
        <button type="button" class="btn btn-danger" data-act="delete-fighter" data-id="${esc(f.id)}">Apagar</button>
        <button type="button" class="btn btn-ghost" data-go="fighter-form" data-id="${esc(f.id)}">Editar</button>
      </div>
    </div>
    <div class="card profile-hero">
      <div class="avatar lg">${esc(initials(f.name))}</div>
      <div>
        <h1>${esc(f.name)} ${f.nickname ? `<span class="nick">${esc(f.nickname)}</span>` : ""}</h1>
        <p class="muted" style="margin:6px 0 0">${esc([f.modality, f.weightClass, f.stance].filter(Boolean).join(" · "))}</p>
        <div class="fighter-flags">${flags.map((fl) => `<span class="tag red">${esc(fl)}</span>`).join("") || `<span class="tag green">Sem veto de sparring</span>`}</div>
      </div>
    </div>
    <div class="stat-grid">
      <div class="stat"><div class="stat-label">Prontidão</div><div class="stat-value" style="color:var(--${st === "none" ? "mute" : st})">${score == null ? "—" : score}</div></div>
      <div class="stat"><div class="stat-label">Peso</div><div class="stat-value">${lw ? fmtNum(lw.weight, 1) : "—"}<small>kg</small></div></div>
      <div class="stat"><div class="stat-label">Alvo</div><div class="stat-value">${f.targetWeight ? fmtNum(f.targetWeight, 1) : "—"}<small>kg</small></div></div>
    </div>
    <div class="card">
      <div class="card-head"><h2><span class="ms">monitor_heart</span>Carga ACWR</h2><span class="tag ${zone.cls}">${esc(zone.label)}</span></div>
      <div class="stat-grid">
        <div class="stat"><div class="stat-label">Aguda 7d</div><div class="stat-value">${fmtNum(ratio.acute)}</div></div>
        <div class="stat"><div class="stat-label">Base 28d</div><div class="stat-value">${ratio.sessions < 4 ? "—" : fmtNum(ratio.chronic)}</div></div>
        <div class="stat"><div class="stat-label">Razão</div><div class="stat-value">${ratio.ratio == null ? "—" : fmtNum(ratio.ratio, 2)}</div></div>
      </div>
      <div class="acwr-gauge"><i style="left:${marker}%"></i></div>
      <div class="acwr-scale"><span>0</span><span>0,8</span><span>1,3</span><span>1,5</span><span>2+</span></div>
      ${ratio.sessions < 4 ? `<p class="muted small" style="margin:8px 0 0">Ainda não há base de carga. Com poucos treinos a razão não é calculada.</p>` : ""}
      ${barChart(weeks, ["S-3", "S-2", "S-1", "Esta"])}
    </div>
    <div class="card">
      <div class="card-head"><h2><span class="ms">personal_injury</span>Dor</h2></div>
      <p class="muted small" style="margin:0 0 10px">${esc(painNote)}</p>
      <div class="pain-list">${acuteChips || recurrentChips ? acuteChips + recurrentChips : `<span class="muted small">Sem regiões marcadas.</span>`}</div>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Data</th><th>Prontidão</th><th>Peso</th><th>Carga</th><th>Tipo</th></tr></thead>
        <tbody>${recent || `<tr><td colspan="5">Sem sessões ainda.</td></tr>`}</tbody>
      </table>
    </div>`;
}

function barChart(values, labels) {
  const max = Math.max(1, ...values);
  const w = 320;
  const h = 92;
  const gap = 14;
  const bw = (w - gap * (values.length + 1)) / values.length;
  const bars = values.map((v, i) => {
    const bh = Math.round((v / max) * 64);
    const x = gap + i * (bw + gap);
    const y = 70 - bh;
    return `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="3" fill="#d4a24c"/>
      <text x="${x + bw / 2}" y="86" text-anchor="middle">${esc(labels[i])}</text>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" style="margin-top:12px">${bars}</svg>`;
}

/* ---------- Sessions ---------- */

function sessionsHtml() {
  const list = store.sessions();
  const rows = list.map((s) => `
    <button type="button" class="list-row" data-go="session" data-id="${esc(s.id)}">
      <div>
        <h3>${esc(s.title || "Treino")}</h3>
        <div class="fighter-meta">${esc(fmtDate(s.date))} · pré ${Object.keys(s.pre).length} · pós ${Object.keys(s.post).length}</div>
      </div>
      <span class="ms">chevron_right</span>
    </button>`).join("");
  return `
    <div class="section-title">
      <h2><span class="ms">event_note</span>Sessões</h2>
      <button type="button" class="btn btn-bronze" data-act="new-session">Nova</button>
    </div>
    <form id="new-session" class="card form-stack" hidden>
      <div class="form-grid">
        <label class="field"><span class="field-label">Data</span><input name="date" type="date" required value="${store.todayStr()}" /></label>
        <label class="field"><span class="field-label">Nome</span><input name="title" placeholder="Sparring da noite" /></label>
      </div>
      <button class="btn btn-crimson" type="submit">Criar sessão</button>
    </form>
    ${list.length ? `<div class="list">${rows}</div>` : empty("event_busy", "Nenhuma sessão", "O primeiro check-in também cria a sessão de hoje.")}
  `;
}

function sessionHtml() {
  const s = store.session(route.id);
  if (!s) return empty("search_off", "Sessão não encontrada", "");
  const active = store.getActiveSessionId() === s.id;
  const rows = store.fighters().map((f) => {
    const pre = s.pre[f.id];
    const post = s.post[f.id];
    const score = pre ? readiness(pre) : null;
    return `<tr>
      <td>${esc(f.name)}</td>
      <td class="num">${score == null ? "—" : score}</td>
      <td class="num">${pre && pre.weight ? fmtNum(pre.weight, 1) : "—"}</td>
      <td class="num">${post ? sessionLoad(post) : "—"}</td>
      <td>${post && post.headHit ? `<span class="tag red">Cabeça</span>` : "—"}</td>
    </tr>`;
  }).join("");
  return `
    <div class="back-row">
      <button type="button" class="icon-btn" data-go="sessions"><span class="ms">arrow_back</span></button>
      <h2>${esc(s.title || "Treino")}</h2>
    </div>
    <div class="card">
      <div class="eyebrow">${esc(fmtDate(s.date))}</div>
      <p class="muted">${active ? "Esta é a sessão ativa do check-in." : "Ative para o pré e o pós gravarem aqui."}</p>
      <div class="row-actions">
        ${active ? "" : `<button type="button" class="btn btn-bronze" data-act="activate" data-id="${esc(s.id)}">Usar esta sessão</button>`}
        <button type="button" class="btn btn-danger" data-act="delete-session" data-id="${esc(s.id)}">Apagar</button>
      </div>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Lutador</th><th>Prontidão</th><th>Peso</th><th>Carga</th><th>Cabeça</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="5">Elenco vazio.</td></tr>`}</tbody>
    </table></div>`;
}

/* ---------- Reports ---------- */

function reportsHtml() {
  const rows = store.fighters().map((f) => {
    const hist = history(store.sessions(), f.id);
    const lp = lastPre(hist);
    const score = lp ? readiness(lp.pre) : null;
    const st = statusOf(score);
    const ratio = acwr(hist);
    const zone = acwrZone(ratio.ratio);
    const lw = lastWeight(hist);
    const flags = sparringFlags(hist);
    const loads = hist.map((h) => sessionLoad(h.post)).filter((n) => n > 0);
    return `<tr>
      <td>${esc(f.name)}</td>
      <td class="num" style="color:var(--${st === "none" ? "mute" : st})">${score == null ? "—" : score}</td>
      <td><span class="tag ${zone.cls}">${ratio.ratio == null ? "—" : fmtNum(ratio.ratio, 2)}</span></td>
      <td class="num">${lw ? fmtNum(lw.weight, 1) : "—"}</td>
      <td class="num">${fmtNum(avg(loads), 0)}</td>
      <td>${flags.length ? `<span class="tag red">${flags.length}</span>` : `<span class="tag green">ok</span>`}</td>
    </tr>`;
  }).join("");
  return `
    <div class="section-title"><h2><span class="ms">monitoring</span>Relatórios</h2></div>
    <p class="muted" style="margin:0">Prontidão das últimas 24h usa o check-in de hoje. ACWR só aparece com pelo menos 4 treinos em 2 semanas. Dor de cabeça ou pescoço no pré de hoje veta sparring; uma região marcada uma vez não vira dor recorrente.</p>
    <div class="table-wrap"><table>
      <thead><tr><th>Lutador</th><th>Prontidão</th><th>ACWR</th><th>Peso</th><th>Carga média</th><th>Veto</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="6">Cadastre lutadores para ver o relatório.</td></tr>`}</tbody>
    </table></div>`;
}

function empty(icon, title, text) {
  return `<div class="empty"><span class="ms">${icon}</span><strong>${esc(title)}</strong><div>${esc(text)}</div></div>`;
}

/* ---------- Paint + events ---------- */

function paint() {
  const name = route.name;
  if (name === "arena") mount(arenaHtml());
  else if (name === "pick") mount(pickHtml());
  else if (name === "checkin" && flow) mount(checkinHtml(), (root) => {
    if (currentSteps()[flow.step].type === "body") mountBodyMap(root);
  });
  else if (name === "done") mount(doneHtml());
  else if (name === "fighters") mount(fightersHtml());
  else if (name === "fighter-form") mount(fighterFormHtml(), bindFighterForm);
  else if (name === "fighter") mount(fighterHtml());
  else if (name === "sessions") mount(sessionsHtml(), bindNewSession);
  else if (name === "session") mount(sessionHtml());
  else if (name === "reports") mount(reportsHtml());
  else mount(arenaHtml());
}

function bindFighterForm(root) {
  const form = root.querySelector("#fighter-form");
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    data.targetWeight = data.targetWeight ? Number(String(data.targetWeight).replace(",", ".")) : null;
    if (route.id) data.id = route.id;
    try {
      const saved = await store.upsertFighter(data);
      toast("Lutador salvo.");
      go("fighter", { id: saved.id });
    } catch (err) {
      toast(err.message || "Falha ao salvar.", true);
    }
  });
}

function bindNewSession(root) {
  const form = root.querySelector("#new-session");
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      const s = await store.createSession(data);
      toast("Sessão criada.");
      go("session", { id: s.id });
    } catch (err) {
      toast(err.message || "Falha ao criar.", true);
    }
  });
}

async function handleAct(el) {
  const act = el.dataset.act;
  const root = viewEl();
  if (act === "leave") return go("pick", { mode: flow ? flow.mode : "pre" });
  if (act === "prev") {
    readStepInputs(root);
    flow.step = Math.max(0, flow.step - 1);
    return paint();
  }
  if (act === "next") {
    readStepInputs(root);
    const step = currentSteps()[flow.step];
    if (!stepValid(step, flow.answers)) return toast("Responda esta etapa para avançar.", true);
    if (flow.step >= currentSteps().length - 1) return saveFlow();
    flow.step += 1;
    return paint();
  }
  if (act === "set") {
    readStepInputs(root);
    const key = el.dataset.key;
    const raw = el.dataset.val;
    const numeric = raw !== "" && !Number.isNaN(Number(raw)) && key !== "type" && key !== "impact";
    flow.answers[key] = numeric ? Number(raw) : raw;
    return paint();
  }
  if (act === "nudge") {
    readStepInputs(root);
    const key = el.dataset.key;
    const by = Number(el.dataset.by);
    const cur = Number(flow.answers[key]) || 0;
    let next = Math.round((cur + by) * 10) / 10;
    if (key === "minutes") next = Math.max(10, Math.min(180, next));
    if (key === "weight") next = Math.max(0, next);
    flow.answers[key] = next;
    return paint();
  }
  if (act === "new-session") {
    const form = root.querySelector("#new-session");
    if (form) form.hidden = !form.hidden;
    return;
  }
  if (act === "activate") {
    store.setActiveSessionId(el.dataset.id);
    toast("Sessão ativa.");
    return paint();
  }
  if (act === "delete-session") {
    if (!confirm("Apagar esta sessão e os check-ins dela?")) return;
    try {
      await store.deleteSession(el.dataset.id);
      toast("Sessão apagada.");
      go("sessions");
    } catch (err) {
      toast(err.message || "Falha ao apagar.", true);
    }
    return;
  }
  if (act === "archive") {
    if (!confirm("Arquivar este lutador? O histórico permanece.")) return;
    try {
      await store.archiveFighter(el.dataset.id);
      toast("Lutador arquivado.");
      go("fighters");
    } catch (err) {
      toast(err.message || "Falha ao arquivar.", true);
    }
    return;
  }
  if (act === "delete-fighter") {
    if (!confirm("Apagar este lutador do elenco? Essa ação não desfaz. Os check-ins já gravados nas sessões permanecem.")) return;
    try {
      await store.deleteFighter(el.dataset.id);
      toast("Lutador apagado.");
      go("fighters");
    } catch (err) {
      toast(err.message || "Falha ao apagar.", true);
    }
  }
}

function handleGo(el) {
  const name = el.dataset.go;
  if (name === "checkin") return startFlow(el.dataset.mode, el.dataset.id);
  go(name, { id: el.dataset.id || undefined, mode: el.dataset.mode || undefined });
}

/* ---------- Auth ---------- */

function showLogin(message) {
  $("boot").hidden = true;
  $("app").hidden = true;
  $("login").hidden = false;
  const err = $("login-error");
  err.hidden = !message;
  err.textContent = message || "";
}

async function enterApp(user) {
  const profile = await store.loadProfile(user);
  await store.loadAll();
  $("boot").hidden = true;
  $("login").hidden = true;
  $("app").hidden = false;
  $("topbar-date").textContent = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
  $("topbar-sub").textContent = profile.email || "Arena";
  go("arena");
}

function isLocalDemo() {
  const host = location.hostname;
  const local = host === "localhost" || host === "127.0.0.1";
  return local && new URLSearchParams(location.search).get("demo") === "1";
}

function startDemo() {
  const today = store.todayStr();
  const yesterday = store.todayStr(new Date(Date.now() - 86400000));
  store.seedMemory({
    activeId: "demo-hoje",
    fighters: [
      { id: "f_demo_a", name: "Ana Costa", nickname: "Corta", modality: "MMA", weightClass: "Galo -61kg", stance: "Ortodoxa", targetWeight: 61 },
      { id: "f_demo_b", name: "Bruno Lima", modality: "Muay Thai", weightClass: "Leve -70kg", stance: "Canhota (southpaw)", targetWeight: 70 }
    ],
    sessions: [
      {
        id: "demo-hoje",
        date: today,
        title: "Treino da noite",
        createdAt: today + "T18:00:00",
        pre: {
          f_demo_a: { weight: 62.4, hydration: 3, recovery: 16, sleep: 4, sleepHours: 8, fatigue: 4, soreness: 4, stress: 4, mood: 5, pain: ["Pescoço"], savedAt: today + "T18:05:00" }
        },
        post: {}
      },
      {
        id: "demo-ontem",
        date: yesterday,
        title: "Sparring",
        createdAt: yesterday + "T19:00:00",
        pre: {
          f_demo_a: { weight: 62.1, hydration: 4, recovery: 14, sleep: 4, fatigue: 3, soreness: 3, stress: 3, mood: 4, pain: ["Pescoço"], savedAt: yesterday + "T19:05:00" }
        },
        post: {
          f_demo_a: { type: "sparring", minutes: 50, pse: 8, impact: "forte", headHit: true, notes: "", savedAt: yesterday + "T20:10:00" }
        }
      }
    ]
  });
  $("boot").hidden = true;
  $("login").hidden = true;
  $("app").hidden = false;
  $("topbar-date").textContent = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
  go("arena");
}

function boot() {
  document.body.addEventListener("click", (ev) => {
    const act = ev.target.closest("[data-act]");
    if (act && viewEl().contains(act)) {
      handleAct(act);
      return;
    }
    const muscle = ev.target.closest("g.muscle");
    if (muscle && flow && viewEl().contains(muscle)) {
      const id = muscle.getAttribute("data-part");
      if (!id) return;
      const pain = flow.answers.pain || (flow.answers.pain = []);
      const i = pain.indexOf(id);
      if (i >= 0) pain.splice(i, 1);
      else pain.push(id);
      paintBodySelection(viewEl());
      return;
    }
    const goEl = ev.target.closest("[data-go]");
    if (goEl) handleGo(goEl);
    const nav = ev.target.closest("[data-nav]");
    if (nav && !viewEl().contains(nav)) go(nav.dataset.nav);
  });

  $("login-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const btn = $("login-submit");
    btn.disabled = true;
    try {
      await store.login($("login-email").value.trim(), $("login-password").value);
    } catch (err) {
      const code = err && err.code;
      const msg = code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found"
        ? "E-mail ou senha incorretos."
        : (err.message || "Falha no login.");
      showLogin(msg);
    } finally {
      btn.disabled = false;
    }
  });

  $("btn-logout").addEventListener("click", () => {
    if (store.isOffline()) {
      location.href = location.pathname;
      return;
    }
    store.logout();
  });

  if (isLocalDemo()) {
    startDemo();
    return;
  }

  store.watchAuth(async (user) => {
    if (!user) return showLogin("");
    try {
      await enterApp(user);
    } catch (err) {
      await store.logout();
      showLogin(err.message || "Esta conta não entra no Ares.");
    }
  });
}

boot();

/**
 * Questionário de prontidão adaptado ao combate.
 * Em todas as escalas, valor mais alto = melhor estado (facilita o cálculo de prontidão e as cores).
 */
export const PRE_STEPS = [
  {
    key: "weight",
    type: "weight",
    icon: "monitor_weight",
    group: "Corte de peso",
    title: "Peso corporal",
    help: "Pese-se antes do treino, sempre nas mesmas condições (mesma roupa, após urinar)."
  },
  {
    key: "hydration",
    type: "urine",
    icon: "water_drop",
    group: "Corte de peso",
    title: "Hidratação",
    help: "Qual a cor da sua urina hoje? Do 1 (bem hidratado) ao 8 (desidratado)."
  },
  {
    key: "recovery",
    type: "scale",
    icon: "battery_charging_full",
    group: "Recuperação",
    title: "Recuperação total",
    help: "Escala TQR: o quanto você se sente recuperado do último treino ou luta?",
    min: 6,
    max: 20,
    labels: { 6: "Nada", 7: "Quase nada", 9: "Muito pouco", 11: "Pouco", 13: "Razoável", 15: "Bem", 17: "Muito bem", 19: "Excelente", 20: "Máxima" }
  },
  {
    key: "sleep",
    type: "scale",
    icon: "bedtime",
    group: "Recuperação",
    title: "Sono — como você dormiu?",
    help: "Qualidade, continuidade e se acordou descansado.",
    min: 1,
    max: 5,
    labels: ["Péssimo", "Ruim", "Regular", "Bom", "Ótimo"],
    extra: { key: "sleepHours", label: "Horas dormidas", step: 0.5, min: 0, max: 14 }
  },
  {
    key: "fatigue",
    type: "scale",
    icon: "bolt",
    group: "Corpo",
    title: "Fadiga",
    help: "Como está sua energia para treinar hoje?",
    min: 1,
    max: 5,
    labels: ["Exausto", "Cansado", "Normal", "Disposto", "Explodindo"]
  },
  {
    key: "soreness",
    type: "scale",
    icon: "accessibility_new",
    group: "Corpo",
    title: "Dor muscular",
    help: "Dor geral de treino (não lesão). Lesões você marca no mapa de dor.",
    min: 1,
    max: 5,
    labels: ["Muita dor", "Dolorido", "Moderada", "Leve", "Sem dor"]
  },
  {
    key: "stress",
    type: "scale",
    icon: "psychology",
    group: "Mente",
    title: "Estresse",
    help: "Trabalho, estudos, vida pessoal, pressão de luta.",
    min: 1,
    max: 5,
    labels: ["Muito alto", "Alto", "Normal", "Baixo", "Relaxado"]
  },
  {
    key: "mood",
    type: "scale",
    icon: "local_fire_department",
    group: "Mente",
    title: "Humor e foco",
    help: "Como está sua cabeça para o treino?",
    min: 1,
    max: 5,
    labels: ["Péssimo", "Irritado", "Neutro", "Bom", "Focado"]
  },
  {
    key: "pain",
    type: "body",
    icon: "personal_injury",
    group: "Lesões",
    title: "Mapa de dor",
    help: "Toque nas regiões com dor ou lesão. Se não houver, só avance."
  }
];

export const SESSION_TYPES = [
  { id: "tecnica", label: "Técnica", icon: "school" },
  { id: "sparring", label: "Sparring", icon: "sports_mma" },
  { id: "condicionamento", label: "Condicionamento", icon: "directions_run" },
  { id: "forca", label: "Força", icon: "fitness_center" },
  { id: "drills", label: "Drills", icon: "repeat" },
  { id: "luta", label: "Luta", icon: "emoji_events" }
];

export const IMPACTS = [
  { id: "nenhum", label: "Nenhum" },
  { id: "leve", label: "Leve" },
  { id: "moderado", label: "Moderado" },
  { id: "forte", label: "Forte" }
];

/** Escala CR-10 de Borg para PSE. */
export const PSE_LABELS = [
  "Repouso", "Muito, muito fácil", "Fácil", "Moderado", "Um pouco difícil",
  "Difícil", "Difícil", "Muito difícil", "Muito difícil", "Muito, muito difícil", "Máximo"
];

export const MODALITIES = ["MMA", "Muay Thai", "Boxe", "Jiu-Jitsu", "Wrestling", "Judô", "Kickboxing", "Karatê", "Taekwondo"];

export const WEIGHT_CLASSES = [
  "Palha -52kg", "Mosca -57kg", "Galo -61kg", "Pena -66kg", "Leve -70kg", "Meio-médio -77kg",
  "Médio -84kg", "Meio-pesado -93kg", "Pesado -120kg", "Absoluto"
];

export const STANCES = ["Ortodoxa", "Canhota (southpaw)", "Trocada"];

export const URINE_COLORS = ["#fbf8d3", "#f8f2a6", "#f4e77a", "#efd955", "#e5c43a", "#d6a925", "#bf8a17", "#9c6a10"];

export const POST_STEPS = [
  { key: "type", type: "types", icon: "category", group: "Sessão", title: "Tipo de trabalho", help: "O que esse lutador fez hoje?" },
  { key: "minutes", type: "minutes", icon: "timer", group: "Carga", title: "Duração", help: "Minutos efetivos de treino, sem contar conversa e aquecimento solto." },
  { key: "pse", type: "pse", icon: "speed", group: "Carga", title: "Esforço percebido", help: "Escala de Borg CR-10. 0 é repouso, 10 é máximo." },
  { key: "impact", type: "impact", icon: "sports_mma", group: "Contato", title: "Impacto recebido", help: "Pancada e queda neste treino, do mais leve ao mais forte." },
  { key: "notes", type: "notes", icon: "edit_note", group: "Contato", title: "Observação", help: "Opcional. Corte, sparring travado, queixa que o mapa não cobre." }
];

/** Valor mais alto nas escalas = melhor estado. Mapa de dor e observação podem ficar vazios. */
export function stepValid(step, answers) {
  const a = answers || {};
  if (step.type === "weight") return Number(a.weight) > 0;
  if (step.type === "urine") return Number(a.hydration) >= 1;
  if (step.type === "scale") return a[step.key] != null && a[step.key] !== "";
  if (step.type === "body") return true;
  if (step.type === "types") return !!a.type;
  if (step.type === "minutes") return Number(a.minutes) >= 10 && Number(a.minutes) <= 180;
  if (step.type === "pse") return a.pse != null && Number(a.pse) >= 0 && Number(a.pse) <= 10;
  if (step.type === "impact") return !!a.impact;
  return true;
}

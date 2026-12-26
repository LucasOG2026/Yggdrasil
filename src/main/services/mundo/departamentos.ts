/**
 * Prédios do mundo. Para criar um departamento novo basta acrescentar um item em DEPARTAMENTOS: a planta, as mesas
 * e a navegação da tela são geradas a partir desta lista.
 */
export interface Predio {
  id: string;
  /** Função do lugar: é o nome usado em textos, pedidos e classificação. */
  nome: string;
  /** Nome do salão em Midgard, mostrado junto da função. */
  mito: string;
  finalidade: string;
  cor: string;
  tipo: "departamento" | "comum";
  /** Sala temática que a tela monta dentro do prédio. */
  tema: string;
}

export const DEPARTAMENTOS: (Predio & { regra: RegExp })[] = [
  { id: "direcao", mito: "Valhalla", nome: "Direção", finalidade: "Coordena os times e distribui tarefas", cor: "#C15F3C", tipo: "departamento",
    tema: "conselho", regra: /coordena|dono do projeto|maestro|diretor|gest(ão|or)|project.?manager|coordinator/i },
  { id: "seguranca", mito: "Himinbjörg", nome: "Segurança", finalidade: "Audita riscos, acessos e LGPD", cor: "#5B6B8C", tipo: "departamento",
    tema: "monitoramento", regra: /seguran|lgpd|security/i },
  { id: "operacoes", mito: "Salão de Mimir", nome: "Operações", finalidade: "Organiza skills, arquivos e o próprio ambiente", cor: "#8A7355", tipo: "departamento",
    tema: "biblioteca", regra: /curador|skills|workspace|context manager|organizer|orchestrator|installer|administrador/i },
  { id: "conteudo", mito: "Salão de Bragi", nome: "Estúdio de Conteúdo", finalidade: "Escreve, grava e distribui", cor: "#B5838D", tipo: "departamento",
    tema: "estudio", regra: /conte[uú]do|\bseo\b|roteir|audiovisual|distribui|engajamento|v[ií]deo|copywriter/i },
  { id: "qualidade", mito: "Glitnir", nome: "Qualidade", finalidade: "Revisa, testa e aprova entregas", cor: "#6A8E7F", tipo: "departamento",
    tema: "laboratorio", regra: /revis|teste|qualidade|\bqa\b|auditor|reviewer/i },
  { id: "design", mito: "Fólkvangr", nome: "Design", finalidade: "Desenha telas e identidade visual", cor: "#D4A27F", tipo: "departamento",
    tema: "atelie", regra: /design|ui\/ux|\bux\b|telas|painel|\barte\b/i },
  { id: "engenharia", mito: "Forja dos Anões", nome: "Engenharia", finalidade: "Constrói sistemas, APIs e bancos", cor: "#4F7CAC", tipo: "departamento",
    tema: "servidores", regra: /back.?end|front.?end|\bapi\b|banco|desenvolvedor|developer|whatsapp|\bia\b|sistema|engenh/i },
];

export const COMUNS: Predio[] = [
  { id: "reunioes", mito: "Thing", nome: "Centro de Reuniões", finalidade: "Salas para trabalho em grupo", cor: "#7D6B91", tipo: "comum", tema: "reunioes" },
  { id: "cafe", mito: "Taverna do Hidromel", nome: "Café", finalidade: "Pausa e conversa", cor: "#A8763E", tipo: "comum", tema: "cafe" },
  { id: "loja", mito: "Tesouro de Andvari", nome: "Loja", finalidade: "Roupas, acessórios e decoração", cor: "#C98B5E", tipo: "comum", tema: "loja" },
  { id: "galeria", mito: "Gladsheim", nome: "Galeria de Conquistas", finalidade: "Placar geral e feitos dos agentes", cor: "#C9A227", tipo: "comum", tema: "galeria" },
  { id: "residencial", mito: "Breidablik", nome: "Residencial", finalidade: "Quarto individual de cada agente", cor: "#8FA3AD", tipo: "comum", tema: "quartos" },
];

export const SALAS_REUNIAO = 4;
const IDS = new Set(DEPARTAMENTOS.map((d) => d.id));
export const deptoValido = (id: unknown): id is string => typeof id === "string" && IDS.has(id);

/** Departamento pela função: nome do papel primeiro, depois se é gestor, depois o começo do texto do papel. */
export function classificar(papel: string, textoPapel: string, gestor: boolean): string {
  const acha = (s: string) => DEPARTAMENTOS.find((d) => d.regra.test(s))?.id;
  return acha(papel) ?? (gestor ? "direcao" : undefined) ?? acha(textoPapel.slice(0, 500)) ?? "engenharia";
}

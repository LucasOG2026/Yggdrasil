/**
 * Quem entende de quê. Compara um assunto com o papel, o departamento e as skills de cada agente. É conta de palavras,
 * feita aqui no servidor: não usa IA. Serve para a regra da casa: cada um conversa com o próprio projeto e só procura
 * gente de fora quando lá existe alguém mais qualificado para o assunto.
 */
import { DEPARTAMENTOS } from "./departamentos";

export interface Perfil { id: string; nome: string; papel: string; textoPapel: string; depto: string; skills: string[] }

const VAZIAS = new Set(("para com sem dos das nos nas uma umas uns que quem qual quais como por porque pelo pela pelos pelas mais menos muito sobre entre esse essa este esta isso isto aquele "
  + "aquela seu sua seus suas meu minha ele ela eles elas voce voces preciso precisa precisamos quero queria fazer feito ajuda ajudar projeto agente agentes time equipe sabe entende alguem ninguem "
  + "aqui ali tem ter ser foi sao esta estao the and for with not nao sim responda sempre regras tarefa tarefas usuario usuaria arquivo arquivos").split(" "));
const limpar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Palavras úteis, cortadas no radical para "contrato" casar com "contratos". Siglas curtas (seo, api, css) ficam inteiras. */
export function radicais(s: string): Set<string> {
  const out = new Set<string>();
  for (const p of limpar(s).split(/[^a-z0-9]+/)) if (p.length >= 3 && !VAZIAS.has(p)) out.add(p.length > 6 ? p.slice(0, 6) : p.length > 3 ? p.replace(/s$/, "") : p);
  return out;
}

/** Nota de um agente para o assunto. O papel pesa mais, depois as skills e o departamento; o texto do papel desempata. */
export function qualificacao(assunto: string, p: Perfil): number {
  const quer = radicais(assunto);
  if (!quer.size) return 0;
  const dep = DEPARTAMENTOS.find((d) => d.id === p.depto);
  const papel = radicais(`${p.papel} ${p.nome}`), skills = radicais(p.skills.join(" ")), area = radicais(dep ? `${dep.nome} ${dep.finalidade}` : ""), texto = radicais(p.textoPapel.slice(0, 4000));
  let n = 0;
  for (const w of quer) n += papel.has(w) ? 4 : skills.has(w) ? 3 : area.has(w) ? 2 : texto.has(w) ? 1 : 0;
  if (dep?.regra.test(assunto)) n += 3;
  return n;
}

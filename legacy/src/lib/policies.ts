import { db } from "./db";

type P = [string, string, string, string, string];
// Fontes oficiais. "last_verified" só é preenchido quando alguém realmente verifica (botão na UI), nunca por padrão.
const SEED: P[] = [
  ["Requisitos do Programa de Parcerias do YouTube", "https://support.google.com/youtube/answer/72851",
   "Limiares de inscritos, horas de exibição e views de Shorts para acesso antecipado e receita de anúncios.",
   "Todos os vídeos", "Cumprir limiares; seguir políticas do canal; AdSense; verificação em duas etapas."],
  ["Políticas do canal para monetização (YPP)", "https://support.google.com/youtube/answer/1311392",
   "Inclui conteúdo inautêntico/reutilizado e conformidade geral exigida para ganhar dinheiro.",
   "Canal e vídeos", "Conteúdo original e transformador; evitar produção em massa repetitiva."],
  ["Diretrizes da Comunidade", "https://www.youtube.com/howyoutubeworks/policies/community-guidelines/",
   "Regras sobre spam, desinformação, segurança, violência, assédio, etc.", "Todos os vídeos", "Não violar nenhuma categoria."],
  ["Conteúdo adequado para anunciantes", "https://support.google.com/youtube/answer/6162278",
   "Define o que é adequado para anúncios completos, limitados ou nenhum.", "Todos os vídeos", "Evitar temas sensíveis sem contexto."],
  ["Direitos autorais", "https://support.google.com/youtube/answer/2797466",
   "Uso de material de terceiros, licenças, uso justo, Content ID.", "Vídeo, áudio, imagens", "Usar apenas mídia própria ou licenciada; guardar licenças."],
  ["Conteúdo alterado ou sintético (divulgação)", "https://support.google.com/youtube/answer/14328491",
   "Exige divulgar conteúdo realista alterado ou gerado por IA.", "Vídeos com IA", "Marcar a divulgação ao enviar quando for realista."],
  ["Spam, práticas enganosas e golpes", "https://support.google.com/youtube/answer/2801973",
   "Metadados, títulos e miniaturas enganosos são proibidos.", "Título, miniatura, descrição, tags", "Metadados fiéis ao conteúdo."],
  ["Conteúdo para crianças (COPPA)", "https://support.google.com/youtube/answer/9527654",
   "Marcação 'feito para crianças' é obrigatória e define recursos disponíveis.", "Vídeos", "Declarar corretamente o público."],
  ["Privacidade e falsificação de identidade", "https://support.google.com/youtube/answer/2801895",
   "Proíbe expor dados pessoais e se passar por outras pessoas/canais.", "Todos", "Não imitar pessoas ou marcas."],
];
export function seedPolicies() {
  const ins = db().prepare("INSERT OR IGNORE INTO policies(id,name,source_url,summary,affects,requirements) VALUES(?,?,?,?,?,?)");
  for (const [name, url, sum, aff, req] of SEED) ins.run(url, name, url, sum, aff, req);
}

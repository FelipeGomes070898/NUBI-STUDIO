# SOCIAL MANAGER (repositório: nubi-studio)

Next.js 15 + TypeScript + Tailwind + SQLite (`node:sqlite`) + FFmpeg. Cria projetos de canal, gera roteiro/cenas/imagens/narração, renderiza MP4 real, gera miniaturas e SEO, checa conformidade e envia/agenda no YouTube via API oficial.

## Rodar
```bash
cp .env.example .env.local        # APP_SECRET (32+ chars) é obrigatório
npm install && npm run dev        # Node >= 22.13; requer ffmpeg e (para voz local) espeak-ng
```
Depois: **Configurações → Provedores de IA** e **Google / YouTube** (guia: `docs/GOOGLE_SETUP.md`).

## Fluxo
Projeto de canal → identidade (IA) → criar canal no YouTube (passo manual oficial) → conectar OAuth → roteiro → imagens → narração → render MP4 → validação → miniaturas (3) → SEO editável → conformidade → upload resumável / agendamento (`publishAt`) → calendário sincronizado.

## Sem provedor configurado
- **Texto/IA ausente**: geração por tema, identidade e análise semântica ficam indisponíveis, com erro de configuração acionável. Você ainda pode colar um **roteiro próprio** e renderizar.
- **Imagem real ausente**: cenas usam fundos procedurais FFmpeg (rotulados "não-IA"); logo/banner exigem provedor real.
- **Voz**: espeak-ng local (robótica) ou OpenAI TTS.

## Testes
```bash
npm test            # 35 testes: unitários + integração (stubs locais de Google/OpenAI/Anthropic)
npm run test:render # render FFmpeg real: tsx scripts/render-smoke.ts [16:9|9:16|1:1] [24|30|60]
npm run test:e2e    # navegador real (Playwright) sobre servidor Next de produção + stubs locais
```
Os stubs imitam os protocolos; **não substituem teste contra os serviços reais** (veja a lista de pendências no relatório de entrega).

## Limitações conhecidas
Armazenamento local (sem S3/GCS); fila de jobs em processo (um render por vez, retoma como "falhou → tentar novamente" após reinício); sem geração de vídeo por IA (render por imagens animadas); sem pesquisa web (fontes do roteiro são sugeridas por IA e marcadas como não verificadas); retenção/CTR/tráfego do Analytics não implementados; SQLite no lugar de PostgreSQL.

## Gateway de terceiros (ex.: APIPROMAX, OpenRouter) — Gemini e outros

Em **Configurações → Provedores de IA**, os cartões "Gateway de terceiros (compatível com OpenAI)" (texto, imagem e voz) aceitam qualquer serviço que fale o protocolo OpenAI:

1. **Nome** (livre), **URL base** (normalmente termina em `/v1`; copie da documentação do gateway — o sistema não assume nenhuma), **chave** (digitada só nesta tela; salva criptografada) e **modelo** (ID exato, ex. um modelo Gemini).
2. **Salvar** → **Listar modelos** (consulta `GET {base}/models`) → **Testar conexão**.
3. Chamadas: `/chat/completions`, `/images/generations`, `/audio/speech`. Se o gateway recusar `response_format` ou `size`, o sistema repete sem esses campos.

Limites: vídeo generativo (Veo) **não** passa pelo protocolo OpenAI e não está implementado. A chave de um gateway não funciona no cartão "Google" nativo (`AIza…`). Testado apenas contra um stub local do protocolo, não contra o APIPROMAX real.

## Vídeo por IA (Wan 3.0 / DashScope, direto ou via gateway)

Em **Configurações → Provedores de IA → Vídeo generativo**: nome, **URL base** (só o host, ex. `https://ap-southeast-1.maas.qwencloudapi.com` ou a do seu gateway — sem `/api/v1/...`), **chave** e **modelo** (`wan3.0-video-prime`).

- Protocolo DashScope assíncrono: `POST {base}/api/v1/services/aigc/video-generation/video-synthesis` (header `X-DashScope-Async: enable`) → `GET {base}/api/v1/tasks/{task_id}` até `SUCCEEDED` → download do `video_url`. O caminho completo da sua tela estava cortado; usei o padrão público do DashScope — **confirme com a documentação do seu gateway**.
- Na tela **Novo vídeo**, "Clipes de vídeo por IA" (0 = nenhum, máx. 12) escolhe quantas cenas-chave viram clipe; as demais usam imagem animada. Nada é gerado sem você pedir.
- Custo de referência (da tela do modelo): US$ 0,068/s (480p), 0,14/s (720p), 0,28/s (1080p). Ex.: 4 clipes × 10 s em 480p ≈ US$ 2,72.
- Retomada: o `task_id` é salvo; se o job cair, a tarefa é retomada sem criar (nem cobrar) outra. A chave nunca é enviada ao host do arquivo de vídeo.
- "Testar conexão" só confere URL/autenticação (não gera vídeo, não gasta créditos). Testado apenas contra um stub local do protocolo.

## SOCIAL MANAGER — marca, ADMIN e permissões (Fases 2–3)

Marca: **SOCIAL MANAGER** (plataforma) · **STUDIO** (clientes) · **ADMIN** (proprietário). O repositório mantém o nome técnico `nubi-studio`.

- **Proprietário:** defina `OWNER_EMAIL` no `.env.local` e cadastre-se com esse e-mail. Só essa conta tem o papel `owner` (trocar a variável rebaixa a anterior; nunca "o primeiro a se cadastrar"). Sem `OWNER_EMAIL`, ninguém acessa `/admin`.
- **Painel `/admin`** (visual âmbar, separado do STUDIO): visão geral com dados reais (usuários, vídeos/imagens/áudios/clipes, fila, falhas, tempo médio, chamadas por provedor, erros recentes, auditoria), **usuários** (buscar, suspender/reativar — encerra as sessões na hora —, plano, ajuste de créditos com motivo obrigatório e idempotente, consumo, projetos), **planos** (créditos mensais, duração máx., clipes de IA máx., resolução máx., preço opcional) e **financeiro/créditos** (livro-razão).
- **Segurança:** cada consulta/ação em `src/lib/admin.ts` confere o papel no banco (`assertOwner`) — esconder o menu não é a proteção. Cliente suspenso não entra e perde a sessão. Saldo nunca fica negativo.
- **Honestidade dos números:** receita, MRR, margem e custo de APIs em dinheiro aparecem como **"sem dado"** — exigem gateway de pagamento e tabela de preços por provedor, ainda não implementados.
- **Ainda não feito:** bloqueio de produção por créditos/limites do plano, cobrança, BYOK separado do consumo da plataforma, central de provedores do admin, vídeos longos em blocos, editor multifaixa, Facebook/TikTok, PostgreSQL/Redis/BullMQ/S3 (a stack atual — Next.js + SQLite + fila em processo — foi mantida; migrar só quando houver necessidade real).

## Personagens, cenas, cursos e formatos (Você sabia? / história / crime / espaço)

- **Personagens** (`/characters`): nome, imagem de referência (PNG/JPG/WEBP, validada pelos bytes, até 8 MB; metadados EXIF removidos), descrição fixa da identidade, roupa e voz padrão. Exige **confirmação de que o personagem é fictício/gerado por IA ou autorizado** pela pessoa retratada. Isolado por usuário.
- **Cena com personagem** (`/scene`): cola o prompt (o seu formato funciona), escolhe formato (9:16 etc.), duração 2–15 s e resolução; gera **um clipe** pelo provedor de vídeo, enviando a imagem como referência (imagem→vídeo, com modelo i2v opcional configurável no provedor). Roda em segundo plano, mostra estimativa de custo, retoma a mesma tarefa sem nova cobrança e rotula o arquivo como gerado por IA.
- **Tipos de conteúdo** no estúdio de vídeo: Documentário/história, História/crime/mistério (só fatos documentados, sem acusar pessoas, sem violência gráfica), **Você sabia?** (gancho em 3 s, uma curiosidade por bloco) e **Curso/aula**. Escolher um personagem aplica a voz dele, usa a referência nos clipes de IA e acrescenta o aviso de conteúdo sintético na descrição.
- **Cursos** (`/courses`): a IA monta módulos e aulas; cada aula abre o estúdio já preenchida e só é produzida quando você clicar.
- **Limites reais:** o sistema **não clona voz** (a voz "do Luciano" em vídeos anteriores veio de outro serviço); voz e sincronia labial dentro do clipe só existem se o modelo gerar áudio; a semelhança do rosto **não é garantida idêntica**; o campo `img_url` em base64 e os modelos i2v seguem o padrão público do DashScope e **precisam ser confirmados na documentação do seu gateway**; Veo não passa por gateway OpenAI. Testado só contra stubs locais.

## Descobrir e remodelar canais (sem copiar) + plano de 30 dias

Menu **Descobrir e remodelar canais** (`/discover`):

1. **Busca** pela API oficial (`search.list` + `channels.list` + vídeos recentes), usando a sua conta Google conectada e a sua cota (~100 unidades por busca, ~2 por canal; limite diário padrão 10.000). Filtros: tema, idade máxima do canal (filtrada pela data de criação real), mínimo de inscritos, país e idioma. Mostra inscritos, views, views/dia, % de Shorts e os vídeos mais vistos.
2. **"Já monetizou" não é verificável:** o YouTube **não informa** o status de monetização de canais de terceiros (dado privado do dono). O sistema **deduz** a probabilidade de o canal já ter atingido os requisitos do YPP a partir de números públicos e **nunca afirma** que ele é monetizado.
   - Cálculo transparente (`src/lib/eligibility.ts`): inscritos (≥ 1.000) + horas estimadas = views em vídeos longos × duração média × retenção **assumida de 25–60%** (intervalo, não valor exato; meta 4.000 h) ou views de Shorts (meta 10 mi em 90 dias). Níveis: alta, provável, possível, baixa, sem dado. Ex.: 1.000 inscritos e 100 mil views num vídeo de 8 min → ~3.300–8.000 h → **provável**.
   - Filtro opcional por probabilidade mínima na busca. Horas reais, AdSense, revisão e políticas continuam privados do dono.
3. **Remodelar** (cria só um rascunho): a IA explica por que o canal parece funcionar (hipóteses) e propõe uma **ideia nova** — outro nome, identidade, ângulo e roteiros; opcionalmente analisa também canais com ideia parecida (+100 de cota) para diferenciar. **Anti-cópia determinística:** nomes iguais/quase iguais ao da referência e títulos com forte sobreposição são removidos do plano.
4. **Plano de 30 dias:** posicionamento, nomes, descrição, paleta/logo/capa, cadência, temas, cronograma datado (longos e Shorts), modelo de roteiro, metas semanais rumo ao YPP, KPIs, riscos de política e checklist. O YPP depende de requisitos oficiais e de aprovação — o plano busca acelerar e **não garante** monetização em 30 dias.
5. **Confirmar** (caixa de confirmação obrigatória): cria o projeto do canal com identidade, estratégia e cronograma e gera imagem de perfil e capa (precisa de IA de imagem). Não cria o canal no YouTube (a API não permite) e não produz nem publica vídeos sozinho — cada item do cronograma abre o estúdio já preenchido.
6. **Análise de desempenho por IA** na página do canal: usa só as métricas reais atualizadas (inscritos, views, horas, uploads), o cronograma e os marcos do YPP; sem métricas, informa que não há dados.

Riscos: canais produzidos em massa e repetitivos podem ser tratados como "conteúdo inautêntico/reutilizado" e perder monetização; use voz, edição e comentário originais. Testado só contra stubs locais da API.


## Planos, créditos e preços

Três planos escalonados (a cada degrau, ×3): **Iniciante** (7 vídeos/semana, 150 créditos/mês), **Crescimento** (21/semana, 450) e **Profissional** (63/semana, 1350). Todos: vídeos de até 30 min, 1080P. Custo: **1 crédito por minuto** de vídeo, cobrado ao criar (idempotente); crédito mensal concedido uma vez por mês; o proprietário não tem limites.

Preços: o ADMIN (em dólar) calcula custo de IA + servidor por crédito, aplica seu lucro e as taxas de pagamento e grava o preço do plano; o cliente vê em reais (câmbio atualizável pela API pública). Os custos unitários são **estimativas editáveis** — confirme com as faturas reais. Não há cobrança automática: o plano é atribuído pelo ADMIN.

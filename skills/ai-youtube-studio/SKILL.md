---
name: ai-youtube-studio
description: Contexto completo do projeto AI YouTube Studio (Next.js + FFmpeg + YouTube API). Use ao continuar, depurar, testar ou estender o sistema de criação de canais, produção de vídeo com IA, upload/agendamento no YouTube, provedores de IA, conformidade e monetização.
---

# AI YouTube Studio — skill do projeto

Plataforma web que cria projetos de canal do YouTube, gera roteiro/cenas/imagens/narração, **renderiza MP4 real com FFmpeg**, gera miniaturas e SEO, checa conformidade e envia/agenda vídeos pela API oficial do YouTube.

Repositório: `felipegomes070898/nubi-studio` · branch de desenvolvimento: `ccr-7436778a-cr7m7n`.

## Regras de ouro (decisões do usuário — não quebrar)
1. **Nunca simular**: sem provedor/credencial, a função fica indisponível com erro de configuração acionável. Nada de resposta de IA, imagem, vídeo ou sucesso de API falsos.
2. **Nunca afirmar sucesso sem confirmação da API** (conexão só após `channels.list?mine=true`; "publicado" só quando `privacyStatus=public` confirmado).
3. **A API do YouTube não cria canais.** O fluxo é: criar projeto → gerar identidade → usuário cria o canal em youtube.com/create_channel → conectar via OAuth → app valida e aplica o que a API permite. Foto de perfil é manual no Studio.
4. **Nunca contornar** restrições do Google (uploads de API não verificada ficam privados; cota; miniaturas exigem canal verificado). Detectar e informar.
5. **Nunca garantir monetização/aprovação.** Relatórios de conformidade são triagem interna (APPROVED / REVIEW REQUIRED / BLOCKED).
6. **Nunca publicar sem confirmação explícita** do usuário (checkbox na tela do vídeo).
7. **Segredos nunca vão ao frontend** nem ao chat; chaves e tokens ficam criptografados (AES-256-GCM, `APP_SECRET`).
8. Visuais locais (FFmpeg) são **rotulados "não-IA"**; fontes sugeridas por IA são marcadas como **não verificadas**.
9. Todo erro usa o formato padronizado: o que falhou, motivo, integração, o que falta, como corrigir, se pode repetir (`src/lib/errors.ts`).

## Stack e mapa do código
Next.js 15 (App Router, server actions) · TypeScript · Tailwind 3 · SQLite via `node:sqlite` (esquema portável a PostgreSQL) · FFmpeg · espeak-ng (voz local). Node ≥ 22.13.

| Arquivo | Função |
|---|---|
| `src/lib/db.ts` | Esquema (users, channels/`channel_projects`, youtube_accounts, oauth_credentials, *_providers, scripts, scenes, media_assets, generated_videos, thumbnails, render_jobs, publishing_jobs, scheduled_posts, analytics_snapshots, compliance_reports, api_usage, system_logs…), migrações idempotentes, `logSystem`, `usage` |
| `src/lib/errors.ts` | `AppError`, `toView`, `httpJson`, `httpError`, `notConfigured` |
| `src/lib/crypto.ts`, `auth.ts` | AES-GCM, scrypt, sessão por cookie httpOnly, `ownedChannel` (isolamento por usuário) |
| `src/lib/providers/registry.ts` | Catálogo/resolução de provedores (ai, image, voice, video): banco → env → local |
| `providers/llm.ts` | Anthropic e OpenAI, retry, `generateJSON`, `testLLM` |
| `providers/url.ts` | `apiUrl(base, path)`: evita `/v1` duplicado em bases de gateway |
| `providers/video.ts` | Vídeo por IA (DashScope/Wan assíncrono): `generateClip` (retomável por `task_id`), `testVideo` sem custo |
| `providers/image.ts` | OpenAI Images + gráficos locais FFmpeg (fallback não-IA) |
| `providers/voice.ts` | OpenAI TTS + espeak-ng |
| `src/lib/ai-tasks.ts` | Prompts: identidade, pesquisa, roteiro, cenas, SEO, análise de políticas; `splitScript` |
| `src/lib/render.ts` | Render FFmpeg: zoompan, xfade, drawtext, legendas SRT, mix de narração/música/SFX, `validateMp4` |
| `src/lib/pipeline.ts` | Jobs por estágios (pesquisa → roteiro → cenas → imagens → narração → montagem → render → validação → miniaturas → conformidade), retry idempotente |
| `src/lib/thumbs.ts` | 3 variações 1280×720 (≤ 2 MB) |
| `src/lib/compliance.ts`, `similarity.ts` | Checagens locais + análise por IA |
| `src/lib/youtube.ts` | OAuth, refresh, `ytFetch`, `verifyAccount`, stats, `applyChannelSettings`, `applyBanner`, disconnect |
| `src/lib/upload.ts` | Upload resumável com retomada, thumbnails.set, polling, agendamento, sync, reagendar/cancelar |
| `src/lib/monetization.ts` | Limiares YPP; dado ausente = "sem dado" |
| `src/lib/storage.ts` | Assets persistentes em `MEDIA_DIR` + registro com ffprobe |
| `src/app/actions.ts` | Todas as server actions |
| `src/app/(app)/…` | Telas: visão geral, canais, vídeo, calendário, políticas, integrações, `settings/providers`, `settings/google` |
| `docs/GOOGLE_SETUP.md` | Passo a passo do Google Cloud |

## Rodar
```bash
cp .env.example .env.local     # APP_SECRET (32+ chars) obrigatório
npm install && npm run dev     # requer ffmpeg; espeak-ng para voz local
```
Depois configurar em **Configurações → Provedores de IA** e **Google / YouTube**.

Variáveis: `APP_SECRET`, `APP_URL`, `MEDIA_DIR`, `DB_FILE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, opcionais `FONT_FILE`, `UPLOAD_CHUNK_BYTES`. Para testes, os endpoints do Google são sobrescrevíveis (`GOOGLE_TOKEN_URL`, `GOOGLE_AUTH_URL`, `GOOGLE_REVOKE_URL`, `YT_API_BASE`, `YT_UPLOAD_BASE`, `YT_ANALYTICS_BASE`).

## Testes
```bash
npm test             # 48 testes (unit + integração contra stubs locais)
npm run test:render  # tsx scripts/render-smoke.ts [16:9|9:16|1:1] [24|30|60] — FFmpeg e voz reais
npm run test:e2e     # Playwright sobre servidor de produção + stubs (50 verificações)
tsx scripts/shots.ts # capturas de tela (saída em /tmp/claude-0/shots)
```
**Atenção:** Google/OpenAI/Anthropic foram testados só contra **stubs locais** (`tests/stubs.ts`) que imitam os protocolos. Isso valida o código, **não** substitui teste com credenciais reais. Ao rodar `next build`, `scripts/` e `tests/` ficam fora do tsconfig. Mate servidores residuais (`pkill -f next-server`) antes de reexecutar o E2E.

## Gateway de terceiros
Provedor `gateway` (ai/image/voice) no `CATALOG`: nome + URL base + chave + modelo informados pelo usuário (nada hardcoded); "Listar modelos" (`syncModelsForm`) usa `GET /models`; fallback sem `response_format`/`size` em HTTP 400. Vídeo (Veo) via gateway não implementado; vídeo Wan/DashScope implementado (`providers/video.ts`, etapa `generating_clips`, opção `aiClips`). Testes: stub `/gw/v1/*`.

## SOCIAL MANAGER (marca) / ADMIN
Marca SOCIAL MANAGER (STUDIO=clientes, ADMIN=proprietário). `users.role/status/plan_id`, tabelas `plans` e `credit_ledger`. `OWNER_EMAIL` define o proprietário (`syncOwner`). `src/lib/admin.ts` valida `assertOwner` no banco em toda função; telas em `src/app/admin/*`; ações em `src/app/admin/actions.ts`. Receita/custo em dinheiro = "sem dado" até haver pagamento/preços. Pendentes: enforcement de créditos/planos na produção, BYOK, central de provedores do admin, vídeos longos, editor, Facebook/TikTok.

## Personagens / cenas / cursos
`src/lib/characters.ts` (referência validada por bytes, consentimento obrigatório, isolamento), `src/lib/scene.ts` (job de 1 clipe com retomada por `task_id`), `video.ts` aceita `imageFile` (img_url base64, `options.i2vModel`), `ai-tasks.ts` `PRESETS` (documentary/story/didyouknow/course) e `generateSyllabus`. Telas: `/characters`, `/scene`, `/courses`. Sem clonagem de voz.

## Descoberta e remodelagem
`src/lib/discovery.ts` (search/channels/playlistItems/videos oficiais; sinais públicos; NUNCA afirma monetização), `src/lib/remodel.ts` (análise, plano, anti-cópia `nameTooClose`/`titleTooClose`, revisão com dados reais), `src/lib/brand.ts` (logo/banner reutilizável), telas `/discover`, `/discover/[id]`, `PlanPanel` no canal. Tabelas `discoveries`, `remodels`, `channel_reports`.

## Estado (honesto)
**Funciona (testado localmente):** auth, projetos, identidade por IA, OAuth/refresh/revogação, upload resumável com queda injetada, agendar/reagendar/cancelar/sincronizar, render MP4 (3 formatos, 24/30/60 fps, validado), voz local, miniaturas, metadados editáveis, conformidade, provedores com teste de conexão, erros padronizados.

**Nunca testado com serviços reais:** login do Google, identificação do canal, upload/publicação pública, texto/imagem/voz de OpenAI/Anthropic.

**Não implementado:** pesquisa web com fontes reais, S3/GCS, PostgreSQL, fila externa, Analytics avançado (retenção, CTR, tráfego), galeria de mídia, seletor de qualidade de imagem, estimativa de custo em dólares (só tokens), tradução/legendas no YouTube.

## Restrições do YouTube a lembrar
- Projetos de API não verificados: uploads ficam **privados** até a auditoria (o app detecta e informa).
- Cota padrão 10.000/dia; `videos.insert` = 1.600 (≈ 6 uploads/dia).
- App Google em modo Teste: refresh token expira em 7 dias; só usuários de teste autorizam.
- Miniaturas personalizadas exigem canal verificado por telefone (403 vira aviso).
- Agendamento = upload `private` + `publishAt` futuro (≥ 5 min).

## Custos (ordem de grandeza, de memória — conferir preços atuais)
Vídeo de 10 min ≈ 1.600 palavras, 40–80 cenas.
- Roteiro próprio + voz local + fundos FFmpeg: **US$ 0**.
- Texto de IA + TTS OpenAI + fundos FFmpeg: **~US$ 0,30–1**.
- + imagens OpenAI (~60): **~US$ 4–16** (o código não define `quality`; padrão pode ser o mais caro).
- Vídeo por IA (não implementado): ~US$ 0,03–0,75 por segundo conforme o modelo; recomendado modelo **híbrido** (IA só em cenas-chave).
- Alternativas baratas: imagens em qualidade baixa/modelos abertos hospedados, vídeo de arquivo gratuito (Pexels/Pixabay), voz local melhor (Piper).

## Próximos passos sugeridos
1. Primeiro upload real: criar canal no YouTube, configurar Google Cloud, conectar, enviar como privado.
2. Auditoria da API do YouTube para publicação pública.
3. Seletor de qualidade de imagem + estimativa de custo antes de "Gerar".
4. Provedor de vídeo de arquivo gratuito e/ou imagem por modelo aberto; Piper TTS.
5. PostgreSQL, fila externa, S3, analytics completos, galeria de mídia, melhorias de UI (abas na tela do vídeo, responsividade mobile).

## Convenções ao editar
- Preservar o que funciona; não duplicar módulos; reutilizar `registry`, `errors`, `storage`.
- Novo provedor: adicionar ao `CATALOG` em `registry.ts`, implementar função em `providers/<kind>.ts` com `usage()` e `recordResult()`, e cobrir com stub em `tests/stubs.ts`.
- Nova ação com falha previsível: devolver `ErrView` via `toView` e exibir com `<Flash>`/`<ErrorBox>`.
- Commits terminam com as linhas de atribuição pedidas pela sessão; não criar PR sem pedido.

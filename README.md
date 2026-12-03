# AI YouTube Studio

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

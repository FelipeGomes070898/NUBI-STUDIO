# AI YouTube Studio (MVP — Estágios 1–3 parciais)

Plataforma Next.js + TypeScript + Tailwind para criar e gerir canais do YouTube com IA.

## Rodar
```bash
cp .env.example .env.local   # preencha APP_SECRET (32+ chars) e, opcionalmente, ANTHROPIC_API_KEY e GOOGLE_*
npm install && npm run dev   # Node >= 22.13
npm test
```

## Status honesto
| Área | Estado |
|---|---|
| Auth (e-mail/senha scrypt, sessão em cookie httpOnly), isolamento por usuário | ✅ implementado |
| Canais independentes, checklist, auditoria, custo de tokens | ✅ |
| Identidade/estratégia/20 ideias via LLM (Anthropic) | ✅ exige `ANTHROPIC_API_KEY` (sem chave: nada é simulado) |
| OAuth Google/YouTube, refresh token criptografado (AES-256-GCM), leitura de inscritos/views/horas/uploads | ✅ código pronto, **não testado contra o Google** (precisa de credenciais reais) |
| Monitor de monetização (limiares YPP, campos manuais para o que a API não entrega) | ✅ |
| Base de políticas com URLs oficiais; "verificada" só por confirmação humana | ✅ parcial (sem monitoramento automático) |
| Plano de vídeo (pesquisa, roteiro, cenas, metadados) + compliance (similaridade, estrutura, duração, fontes) | ✅ exige LLM; fontes NÃO são verificadas |
| Imagens, voz, clipes, música, render FFmpeg → MP4 | ❌ Estágios 4–5 |
| Miniaturas | ❌ Estágio 6 |
| Upload/agendamento no YouTube, analytics avançado | ❌ Estágios 7–8 |
| PostgreSQL/Supabase, fila de jobs, storage em nuvem | ❌ MVP usa SQLite (`node:sqlite`); esquema portável |

Limitações da API do YouTube: criar o canal, foto de perfil e alguns ajustes são passos manuais (o checklist guia isso).
Nenhum status de conformidade garante aprovação ou monetização.

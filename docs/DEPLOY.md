# Como colocar o SOCIAL MANAGER no ar

O sistema precisa de **disco persistente** (banco SQLite e vídeos), **FFmpeg** e **espeak-ng**. Por isso **não funciona na Vercel** (sem disco persistente: o login não se mantém). Use um servidor/container com volume.

## Variáveis de ambiente
| Variável | Valor |
|---|---|
| `APP_SECRET` | texto aleatório de 32+ caracteres (gere você; criptografa chaves e tokens; **não mude depois**, ou as chaves salvas deixam de abrir) |
| `APP_URL` | a URL pública do site (ex.: `https://seu-site.up.railway.app`) |
| `OWNER_EMAIL` | o seu e-mail: a conta cadastrada com ele vira proprietário e acessa `/admin` |
| `DB_FILE` / `MEDIA_DIR` | já definidos no Dockerfile (`/data/studio.db`, `/data/media`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | só para conectar o YouTube (`GOOGLE_REDIRECT_URI` = `APP_URL` + `/api/youtube/callback`) |

As chaves de IA (texto, imagem, voz) você cola depois, dentro do sistema, em Configurações → Provedores.

## Opção A — Railway (mais simples)
1. railway.com → New Project → Deploy from GitHub repo → `FelipeGomes070898/NUBI-STUDIO`, branch `ccr-7436778a-cr7m7n` (ou a principal, depois de mesclar).
2. Em Settings, o Railway detecta o `Dockerfile` sozinho.
3. Adicione um **Volume** montado em `/data`.
4. Em Variables, preencha a tabela acima.
5. Em Settings → Networking → Generate Domain. Abra o link, cadastre-se com o `OWNER_EMAIL`.

## Opção B — VPS (Hetzner, DigitalOcean, Contabo; ~2 vCPU/4 GB ou mais)
```bash
git clone https://github.com/FelipeGomes070898/NUBI-STUDIO && cd NUBI-STUDIO && git checkout ccr-7436778a-cr7m7n
docker build -t social-manager .
docker run -d --restart=always -p 80:3000 -v social-data:/data \
  -e APP_SECRET=... -e APP_URL=http://SEU_IP -e OWNER_EMAIL=voce@exemplo.com social-manager
```
Para HTTPS, ponha Caddy ou Nginx na frente. Faça backup do volume `social-data`.


## Depois do deploy: passo a passo (≈10 min)

1. Abra o site no Railway e **cadastre-se com o e-mail do `OWNER_EMAIL`** (senha de pelo menos 8 caracteres). Essa conta é a de proprietário e abre o ADMIN.
2. Vá em **Configurações → Provedores de IA**. As chaves você digita **só no campo da tela** (nunca em chat), e depois clica em **Salvar** e **Testar conexão**.

**Texto**
- Card **Gateway de terceiros** → nome `APIPROMAX`, URL base `https://api.apipromax.com.br/v1`, modelo `gemini-3-flash`, sua chave → Salvar → Testar.
- Card **Gateway de terceiros 2** → nome `Groq`, URL base `https://api.groq.com/openai/v1`, modelo `openai/gpt-oss-120b`, sua chave → Salvar → Testar.
- Clique em **Listar modelos** em cada um: a lista mostra **só modelos de texto** (Whisper, Orpheus, guard e embeddings ficam ocultos). Para trocar de modelo no Groq use `openai/gpt-oss-20b` ou `qwen/qwen3.8-27b` no campo Modelo (cada card usa um modelo por vez).
- Marque **Padrão** no que preferir como principal.

**Imagem**
- Card **Gateway de terceiros** (bloco Imagens) → nome `APIPROMAX`, mesma URL base, modelo `gemini-3.1-flash-image`, sua chave → Salvar → Testar.

**Não ative / não use**
- `whisper-*` (transcrição de áudio), `canopylabs/orpheus-*` (voz), `allam-2-7b`, modelos `*guard*`/`*safeguard*` e embeddings: o sistema recusa esses modelos em Texto e Imagem.
- `gemini-3.7-flash` do APIPROMAX: retornou erro 502 nos testes.

**Voz e Vídeo ficam vazios por enquanto**
- Nenhum desses dois gateways tem modelo de **voz em português** nem de **vídeo** disponível. A narração usa a voz local (espeak-ng, robótica) e o vídeo usa FFmpeg com imagens animadas (não é vídeo de IA) até você ter uma chave do Google com Veo ou outra de voz.

3. Teste: crie um canal e um vídeo curto (1 min). Confira em **Novo vídeo** o plano, o saldo e o custo (1 crédito por minuto).

> A Vercel serve só para demonstração: login e cadastro ficam bloqueados lá com um aviso (o disco é efêmero). Use sempre o servidor com volume persistente.

## Observações
- Render de vídeo: ~0,95 s de CPU por segundo de vídeo em 1080p/30 com 4 CPUs (medido). Mais CPUs = mais rápido.
- A imagem Docker ainda **não foi construída nem testada** (sem Docker daemon na sessão de desenvolvimento); o app em si passou nos testes locais.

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

## Observações
- Render de vídeo: ~0,95 s de CPU por segundo de vídeo em 1080p/30 com 4 CPUs (medido). Mais CPUs = mais rápido.
- A imagem Docker ainda **não foi construída nem testada** (sem Docker daemon na sessão de desenvolvimento); o app em si passou nos testes locais.

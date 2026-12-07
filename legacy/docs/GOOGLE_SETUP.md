# Configuração do Google Cloud / YouTube

Nenhuma credencial vai no chat nem no código. Cole-as em **Configurações → Google / YouTube** (o secret é criptografado no servidor) ou use as variáveis de ambiente.

## 1. Projeto e APIs
1. Acesse https://console.cloud.google.com e crie um projeto (ex.: `ai-youtube-studio`).
2. **APIs e serviços → Biblioteca**: habilite **YouTube Data API v3** e **YouTube Analytics API**.

## 2. Tela de consentimento OAuth
1. **APIs e serviços → Tela de consentimento OAuth** → tipo **Externo** → preencha nome do app e e-mails.
2. **Escopos**: adicione
   - `https://www.googleapis.com/auth/youtube` (gerenciar canal e vídeos, miniaturas, banner)
   - `https://www.googleapis.com/auth/youtube.upload` (enviar vídeos)
   - `https://www.googleapis.com/auth/yt-analytics.readonly` (métricas)
3. **Usuários de teste**: adicione o e-mail Google dono do canal. Enquanto o app estiver em modo **Teste**, só esses usuários conseguem autorizar e o *refresh token expira em 7 dias* (será preciso reconectar). Para uso contínuo, publique o app (escopos sensíveis exigem verificação do Google).

## 3. Credencial OAuth
1. **Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web**.
2. **Origens JavaScript autorizadas**: a URL pública do app (ex.: `https://studio.seudominio.com`, ou `http://localhost:3000` em desenvolvimento).
3. **URIs de redirecionamento autorizados** — exatamente (sem barra final):
   `https://studio.seudominio.com/api/youtube/callback` (em dev: `http://localhost:3000/api/youtube/callback`).
4. Copie **Client ID** e **Client secret**.

## 4. Configurar no app
Variáveis (opcional) ou tela de Configurações:
```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GOOGLE_REDIRECT_URI=https://studio.seudominio.com/api/youtube/callback
APP_URL=https://studio.seudominio.com
```
O redirect URI efetivo precisa ser **idêntico** ao cadastrado no Google (erro `redirect_uri_mismatch` caso contrário).

## 5. Fluxo do canal
A API do YouTube **não cria canais**. Crie em https://www.youtube.com/create_channel, volte ao app, clique **Conectar conta Google** no projeto. O app só confirma a conexão após `channels.list?mine=true` retornar um canal.

## 6. Restrições que NÃO dá para contornar
- **Uploads de projetos de API não verificados** (criados após 28/07/2020) ficam **privados** até passarem pela *YouTube API Services Audit*. O app detecta isso (o YouTube devolve `privacyStatus=private`), mostra "publicação pública restrita" e não finge sucesso. Solicite a auditoria em https://support.google.com/youtube/contact/yt_api_form.
- **Cota**: padrão 10.000 unidades/dia; `videos.insert` custa 1.600 (≈6 uploads/dia). Aumento via formulário de extensão de cota.
- **Miniaturas personalizadas** exigem canal com verificação por telefone (o app trata o 403 como aviso).
- **Foto de perfil** não tem endpoint oficial: é passo manual no YouTube Studio (está no checklist).
- Se o refresh token for revogado (ou expirar em modo Teste), a conta fica "Acesso revogado/expirado" e o app pede para reconectar.

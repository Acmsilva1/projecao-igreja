# Projeção Igreja

Aplicativo desktop para operar louvores e Bíblia em uma tela de projeção separada. Funciona 100% offline na máquina da igreja e, quando há internet, sincroniza os dados com um servidor próprio (VPS) e se atualiza sozinho.

## Arquitetura híbrida

```text
Painel web (VPS) ──grava──> SQLite mestre (volume /data)
                                  │
                   GET /api/sync/version · /api/sync/snapshot
                                  │
App Electron (igreja) ──baixa, valida e troca──> SQLite local (somente leitura para conteúdo)
App Electron ──electron-updater──> /updates/latest.yml + instalador NSIS
```

- **Servidor** (`server/`): Node 24 puro, sem dependências npm (usa `node:sqlite` e `node:http`). Painel HTML renderizado no servidor para cadastrar, editar e excluir louvores; API de sincronização; arquivos estáticos de atualização do app. A Bíblia é só leitura.
- **Desktop**: o instalador embute `data/projecao.sqlite`, então projeta offline desde a primeira execução. No primeiro uso o banco é copiado para a pasta de dados do usuário. Não existe edição de conteúdo no desktop.

### Sincronização

- Cada alteração no painel incrementa `app_metadata.data_version` na mesma transação.
- O app consulta `GET /api/sync/version` ao abrir e a cada 10 minutos. Se a versão do servidor for maior que a do banco local, baixa `GET /api/sync/snapshot`: o banco inteiro (`VACUUM INTO`) comprimido com gzip, ~6,5 MB para ~21 MB. O snapshot fica em cache no servidor por versão.
- Por que snapshot completo e não delta: o banco é pequeno, as edições são raras, e o snapshot elimina conflitos, migrações parciais e estados intermediários. O cliente valida tudo antes de trocar (SHA-256 do arquivo, `PRAGMA integrity_check`, contagens mínimas de livros, versículos, louvores e estrofes, louvores sem estrofe e a versão anunciada).
- A troca é atômica: o download vai para `projecao.sqlite.download.tmp`, as configurações locais da máquina (tabela `settings`, como a imagem de fundo) são copiadas para ele, a conexão é fechada, o arquivo é renomeado por cima do banco e a conexão é reaberta.
- A troca só acontece com a projeção em standby. Se houver conteúdo ao vivo, a atualização fica pendente e é aplicada no próximo Esc/standby; a biblioteca do operador recarrega sozinha.
- Sem internet ou com o servidor fora, o app segue com a última cópia, sem erro na tela. O topo da tela do operador mostra o status (OFFLINE, SINCRONIZANDO, ATUALIZADO ou ATUALIZAÇÃO NO STANDBY) e "Dados sincronizados em dd/mm hh:mm".

### Atualização automática do app (NSIS e portátil)

- O alvo principal agora é **NSIS** (instalador `projecao-igreja-setup-<versão>.exe`, instalação por usuário, sem pedir administrador). O `electron-updater` só atualiza apps instalados: o executável **portátil** não tem onde se substituir nem gera `app-update.yml`, então não se atualiza sozinho.
- O portátil continua sendo gerado como alvo extra (`projecao-igreja-portable-<versão>.exe`), útil para teste ou pen drive, sem auto-update.
- Com internet, o app checa `<servidor>/updates/latest.yml` ao abrir e a cada hora, baixa a versão nova em segundo plano e instala **ao fechar**. Nunca reinicia sozinho no meio do culto; o topo mostra "Nova versão instala ao fechar" quando houver uma pronta.

### URL do servidor

- Padrão embutido: `DEFAULT_SERVER_URL` em [electron/config.ts](electron/config.ts) e `build.publish[0].url` no `package.json` (`<servidor>/updates/`). Os dois apontam para `https://projecao-igreja.duckdns.org`; se o domínio mudar, troque nos dois antes de gerar a release.
- Sobrescrever numa máquina sem gerar outro build: variável de ambiente `PROJECAO_SERVER_URL`, ou o arquivo `%APPDATA%\Projeção Igreja\config.json` com `{ "serverUrl": "https://seu-dominio" }`.

## Desenvolvimento do desktop

Requisitos: Node.js 24+, npm 11+. Python 3 e `python-pptx` só para reconstruir a base a partir dos arquivos de origem.

```powershell
npm install
npm run dev
```

O Vite escolhe uma porta aleatória em `127.0.0.1` e abre dentro da janela do Electron. Para apontar o app de desenvolvimento para um servidor local:

```powershell
$env:PROJECAO_SERVER_URL = "http://127.0.0.1:3000"; npm run dev
```

Build e testes:

```powershell
npm run build
npm test            # testes do servidor + cliente de sincronização (download, troca atômica, fallback offline)
```

Sem imagem personalizada, o app usa o papel de parede atual do Windows como standby. Em **Imagem de fundo**, uma imagem local pode substituir esse padrão (PNG/JPG/WEBP até 25 MB); ela fica na pasta de dados do usuário e sobrevive às sincronizações.

## Servidor local

```powershell
cd server
$env:ADMIN_PASSWORD = "uma-senha-com-12+caracteres"
$env:SESSION_SECRET = "um-segredo-aleatorio-com-32+caracteres"
npm start           # http://localhost:3000/admin
npm test
```

Sem `DATA_DIR`, o banco fica em `server/.data/` (ignorado pelo git) e é semeado a partir de `data/projecao.sqlite` na primeira subida.

### Variáveis de ambiente

| Variável | Obrigatória | Padrão | Uso |
| --- | --- | --- | --- |
| `ADMIN_PASSWORD` | sim | — | Senha única do painel (mín. 12 caracteres). Comparada por hash SHA-256 em tempo constante. |
| `SESSION_SECRET` | sim | — | Assina o cookie de sessão (HMAC, mín. 32 caracteres). |
| `PORT` | não | `3000` | Porta HTTP dentro do container. |
| `HOST` | não | `0.0.0.0` | Interface de escuta. |
| `DATA_DIR` | não | `/data` no Docker | Banco mestre e cache de snapshots. |
| `UPDATES_DIR` | não | `/updates` no Docker | Arquivos servidos em `/updates/`. |
| `SEED_DB_PATH` | não | `data/projecao.sqlite` | Semente usada só quando o volume está vazio. |
| `TRUST_PROXY` | não | desligado | `1` atrás de reverse proxy: usa `X-Forwarded-For/Proto/Host`. |
| `COOKIE_SECURE` | não | `auto` | `auto` marca `Secure` quando chega por HTTPS; `true`/`false` força. |
| `SESSION_TTL_DAYS` | não | `90` | Validade do login lembrado (cookie persistente com token assinado, sem estado no servidor, então sobrevive a reinícios). Renova sozinho após 1 dia de uso. Trocar o `SESSION_SECRET` derruba todas as sessões. |
| `LOGIN_MAX_ATTEMPTS` / `LOGIN_WINDOW_MINUTES` | não | `5` / `15` | Rate limit de login por IP. |
| `HOST_PORT` | não | `3080` | Só no compose: porta publicada em `127.0.0.1`. |

### Endpoints

- `GET /healthz`, `GET /api/sync/version`, `GET /api/sync/snapshot` (públicos; o conteúdo é o mesmo que vai embutido no app).
- `GET /updates/<arquivo>` (estático, com suporte a Range).
- Painel: `/login`, `/admin`, `/admin/songs/new`, `/admin/songs/<n>`. API autenticada: `POST /api/auth/login`, `GET|POST /api/songs`, `GET|PUT|DELETE /api/songs/<n>`.
- No painel, as estrofes ficam num campo de texto, na ordem de projeção, separadas por uma linha só com `---` (muitas estrofes têm linha em branco no meio).
- Cookie `HttpOnly` + `SameSite=Strict` e checagem de `Origin` em toda requisição que altera dados.

## Deploy na VPS

1. Clone o repositório na VPS e entre em `server/`.
2. `cp .env.example .env` e preencha `ADMIN_PASSWORD` e `SESSION_SECRET` (o `.env` nunca vai para o git).
3. `docker compose up -d --build`. A imagem é `node:24-alpine`, roda como usuário `node`, com filesystem somente leitura, `mem_limit: 128m`, `cpus: 0.5` e healthcheck em `/healthz`.
4. Aponte o reverse proxy HTTPS para `127.0.0.1:3080` (ex.: Caddy `projecao.seu-dominio { reverse_proxy 127.0.0.1:3080 }`). Mantenha `TRUST_PROXY=1`.
5. Volumes nomeados: `projecao-dados` (`/data`: banco mestre em WAL e cache do snapshot) e `projecao-updates` (`/updates`: arquivos de release). O compose prefixa com o nome do projeto, por exemplo `server_projecao-dados`.
6. Backup consistente: `curl -fo backup-$(date +%F).sqlite.gz https://projecao.seu-dominio/api/sync/snapshot` (dá para pôr no cron). Não copie o `.sqlite` direto do volume com o servidor rodando, por causa do WAL.

Para atualizar o servidor: `git pull && docker compose up -d --build`. O volume preserva os dados; a semente só é usada com o volume vazio.

## Publicar uma release do app

1. Suba a `version` no `package.json` (o `electron-updater` compara versões semver).
2. Opcional: para o instalador já sair com os dados atuais, baixe o snapshot do servidor e substitua `data/projecao.sqlite` pelo arquivo descompactado.
3. `npm run package:win`. A saída vai para `release/` (ignorada pelo git): `projecao-igreja-setup-<v>.exe`, `.exe.blockmap`, `latest.yml` e o portátil.
4. Copie para o volume de atualizações, **o instalador primeiro e o `latest.yml` por último**:

```bash
scp release/projecao-igreja-setup-0.2.0.exe* release/latest.yml usuario@vps:/tmp/release/
docker cp /tmp/release/projecao-igreja-setup-0.2.0.exe projecao-server:/updates/
docker cp /tmp/release/projecao-igreja-setup-0.2.0.exe.blockmap projecao-server:/updates/
docker cp /tmp/release/latest.yml projecao-server:/updates/
```

5. Confira `https://projecao.seu-dominio/updates/latest.yml`. As máquinas baixam a versão nova quando estiverem online e instalam ao fechar o app.

O instalador não é assinado, então o Windows mostra "editor desconhecido" na primeira instalação. As atualizações seguintes rodam em segundo plano.

## Banco de dados

- Migração inicial: [migrations/0001_initial.sql](migrations/0001_initial.sql)
- Gerador e validador dos dados: [scripts/prepare_database.py](scripts/prepare_database.py)
- Base-semente: `data/projecao.sqlite` (também é a semente do servidor)

Para substituir conscientemente uma base-semente já existente, use `python scripts/prepare_database.py --force`; o banco é reconstruído em arquivo temporário e só substituído depois de passar as validações.

A pasta de instalação nunca é gravada: o app trabalha na cópia em `app.getPath('userData')`. A distribuição dos dados bíblicos e da coletânea depende da confirmação de licença e direitos.

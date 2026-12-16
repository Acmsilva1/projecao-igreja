# Projeção Igreja

Aplicativo desktop para operar louvores e Bíblia e projetar o conteúdo em um monitor auxiliar. O app Electron funciona com os dados locais sem internet; quando há conexão, sincroniza o catálogo completo com o servidor da igreja e consulta atualizações do aplicativo.

## Estado atual

- Aplicativo Windows em Electron, React e TypeScript; release desta publicação: **1.0.5**.
- Base local SQLite v5: 66 livros, 31.106 versículos, 757 louvores e 3.067 estrofes. O arquivo distribuído está em `data/projecao.sqlite`.
- O operador e a projeção são janelas separadas. Sem um monitor auxiliar, o app mantém a prévia dentro do operador e não cobre sua tela.
- O menu nativo do Electron está oculto. O cabeçalho do app mostra marca e versão.
- A aba **Templates** reúne quatro temas de projeção, a tarja de título fixa nos louvores e a escolha entre papel de parede do Windows ou um aviso local em PDF/PPTX no standby. Tema e fonte valem para louvores e Bíblia.
- O texto de louvores e versículos se ajusta automaticamente à área da projeção: usa fonte maior em conteúdos curtos e reduz o tamanho para caber em conteúdos longos.

## Uso do operador

O guia detalhado de navegação, projeção, bloqueios, multisseleção e atualização está em [docs/MANUAL-OPERACAO.md](docs/MANUAL-OPERACAO.md).

### Louvores

- Pesquise por número, título ou trecho da letra. A busca ignora diferenças entre maiúsculas/minúsculas e acentos e limita as sugestões a oito.
- Uma entrada formada somente por números busca **prefixos do número oficial**, sem misturar números encontrados dentro do título. O número exato aparece primeiro; por exemplo, `11` lista o louvor 11 antes de correspondências como 110, 111 etc. `01` também encontra o louvor 1.
- Ao selecionar um resultado, a prévia mostra uma estrofe por vez. A seta ou os controles da prévia mudam a estrofe em preparação; projetar começa sempre na estrofe 1.
- A lista de reprodução conserva a ordem escolhida. O botão de play de um item inicia o louvor desde a primeira estrofe. Durante um louvor ao vivo, biblioteca, busca e lista ficam bloqueadas até Esc.

### Bíblia

- Escolha livro, capítulo e versículo; a lista rola até o versículo selecionado. Um versículo é projetado pelo botão de play ao lado dele.
- Multisseleção permite marcar até três versículos individuais, inclusive não consecutivos. O botão de play envia exatamente os marcados em uma tela estática; setas ficam desativadas nesse modo.
- Durante uma projeção bíblica, a navegação da Bíblia permanece disponível e um novo versículo individual pode substituir o atual. Louvores podem ser pesquisados e organizados, mas seus controles de projeção ficam bloqueados enquanto a Bíblia estiver ao vivo.
- Uma projeção de louvor bloqueia a aba Bíblia. Em ambos os tipos, apenas uma fonte fica ao vivo por vez; Esc encerra e volta ao lobby.

## Sincronização e funcionamento offline

O instalador inclui um banco SQLite para uso imediato offline. Na primeira inicialização, o app copia a base para a pasta de dados do usuário; a pasta de instalação não é alterada.

O desktop consulta o servidor ao iniciar e a cada dez minutos. Na instalação virgem, a tela de primeira sincronização mantém a operação bloqueada até concluir a checagem inicial. Quando há dados novos, exibe aviso e progresso, baixa um snapshot versionado, verifica SHA-256, integridade SQLite, contagens e versão, e aplica a troca somente em standby. Uma falha ou falta de rede mantém o banco local atual. Preferências locais de fonte e fundo são preservadas na troca.

Dados novos de louvores e Bíblia são atualizados pelo fluxo de snapshot. A atualização do executável é separada: o app instalado verifica o canal de releases, permite baixar com progresso visível e só fecha para instalar após confirmação. Se o usuário escolher atualizar ao fechar, o app permanece aberto até o download terminar; sem update disponível, continua a confirmação normal de fechamento.

## Desenvolvimento local

Requisitos: Node.js 24 ou superior e npm. Para executar o servidor de sincronização local, também Node.js 24 com `node:sqlite` (sem dependências npm no servidor).

```powershell
npm install
npm run dev
```

O script Vite escolhe uma porta local disponível e abre a janela Electron. Para apontar o app para um servidor local:

```powershell
$env:PROJECAO_SERVER_URL = "http://127.0.0.1:3000"; npm run dev
```

Comandos de validação:

```powershell
npm test
npm run build
```

`npm test` executa testes de API/servidor e de sincronização (aplicação em standby, atualizações, snapshots inválidos e fallback offline). O teste de stress local de busca é descrito no manual técnico abaixo.

## Servidor de dados e atualização

O serviço em `server/` não depende de pacotes npm; usa `node:sqlite` e `node:http`. O Docker Compose publica o serviço apenas em `127.0.0.1:3080`, limita recursos, usa usuário sem privilégios, filesystem somente leitura e volumes persistentes separados para banco/snapshots e releases.

Configuração inicial:

```powershell
cd server
Copy-Item .env.example .env
# Preencha ADMIN_PASSWORD e SESSION_SECRET no server/.env
docker compose up -d --build
```

`server/.env` é segredo local e não deve ser versionado. Consulte a tabela de variáveis e rotas neste arquivo e o fluxo de publicação abaixo.

### Publicar código do servidor na VPS

Após push em `main`, atualize o checkout da aplicação na VPS e reconstrua apenas o serviço deste projeto, preservando os volumes:

```bash
cd /opt/projecao-igreja
git -c safe.directory=/opt/projecao-igreja pull --ff-only origin main
cd /opt/projecao-igreja/server
docker compose -p projecao-igreja up -d --build --wait
curl -fsS http://127.0.0.1:3080/healthz
```

O caminho e identificador do Compose são importantes neste host: sem `-p projecao-igreja`, Compose usa `server`, cria volumes vazios com outro prefixo e entra em conflito com o container `projecao-server`. Verifique também `/api/sync/version` e `/api/sync/snapshot`. Não apague volumes: eles contêm o banco mestre, cache e releases.

### Publicar uma release do aplicativo Windows

1. Atualize `version` em `package.json` e o lockfile com a mesma versão.
2. Confirme que `data/projecao.sqlite` contém a versão de dados que deve acompanhar a instalação nova.
3. Rode `npm test`, `npm run build` e `npm run package:win` em Windows. O último comando só gera o NSIS e remove automaticamente instaladores antigos da pasta `release/` depois de o build atual concluir.
4. O instalador NSIS é `release/projecao-igreja-setup-<versão>.exe`; os metadados do canal de atualização são `release/latest.yml` e `.exe.blockmap`.
5. Envie primeiro o instalador e o blockmap ao host; copie para o volume `/updates` do container `projecao-server`; publique `latest.yml` por último. Isso evita anunciar um arquivo que ainda não terminou de ser copiado.

```powershell
$version = node -p "require('./package.json').version"
scp "release/projecao-igreja-setup-$version.exe" "release/projecao-igreja-setup-$version.exe.blockmap" release/latest.yml root@177.104.143.67:/tmp/
ssh root@177.104.143.67 "docker cp /tmp/projecao-igreja-setup-$version.exe projecao-server:/updates/ && docker cp /tmp/projecao-igreja-setup-$version.exe.blockmap projecao-server:/updates/ && docker cp /tmp/latest.yml projecao-server:/updates/"
```

6. Confira `https://projecao-igreja.duckdns.org/updates/latest.yml`, confirme a versão, compare hash/tamanho e baixe/valide o arquivo anunciado.
7. Depois da validação, apague do volume `/updates` os instaladores e blockmaps anteriores, mantendo somente os arquivos indicados no manifesto atual (`latest.yml`, instalador e blockmap). Exemplo usando a versão do `package.json`:

```powershell
$version = node -p "require('./package.json').version"
ssh root@177.104.143.67 "docker exec projecao-server sh -c `"find /updates -maxdepth 1 -type f -name 'projecao-igreja-setup-*' ! -name 'projecao-igreja-setup-$version.exe' ! -name 'projecao-igreja-setup-$version.exe.blockmap' -delete`""
```

O workflow automatizado executa a mesma limpeza depois de publicar o manifesto.

O workflow `.github/workflows/publish-app.yml` empacota ao receber push em `main` e limpa artefatos de workflow antigos, mantendo o da versão atual. O instalador não é commitado no Git; a pasta `release/` é ignorada pelo Git. A etapa que envia o pacote à VPS requer os secrets `VPS_HOST`, `VPS_USER` e `VPS_SSH_KEY`. Sem eles, GitHub Actions **não** publica na VPS; faça o envio manual e verifique o resultado.

O build gera somente o instalador NSIS; não é distribuído executável portátil. Na primeira instalação o usuário precisa de internet para concluir a sincronização de dados; depois a biblioteca local permite projetar offline.

## Configuração do servidor

| Variável | Obrigatória | Padrão | Finalidade |
| --- | --- | --- | --- |
| `ADMIN_PASSWORD` | Sim | — | Senha do painel administrativo, mínimo 12 caracteres. |
| `SESSION_SECRET` | Sim | — | Assinatura de sessão, mínimo 32 caracteres. |
| `PORT` | Não | `3000` | Porta interna HTTP. |
| `HOST` | Não | `0.0.0.0` | Interface interna de escuta. |
| `DATA_DIR` | Não | `/data` | Banco mestre e snapshots. |
| `UPDATES_DIR` | Não | `/updates` | Instaladores/metadados do auto-updater. |
| `SEED_DB_PATH` | Não | `data/projecao.sqlite` | Base inicial usada somente se o volume estiver vazio. |
| `TRUST_PROXY` | Não | desligado | Habilitar atrás de proxy reverso confiável. |
| `COOKIE_SECURE` | Não | `auto` | Política Secure do cookie de sessão. |
| `SESSION_TTL_DAYS` | Não | `90` | Validade do login lembrado. |
| `LOGIN_MAX_ATTEMPTS` | Não | `5` | Tentativas permitidas por janela. |
| `LOGIN_WINDOW_MINUTES` | Não | `15` | Janela do limitador de login. |
| `HOST_PORT` | Não | `3080` | Porta do host no Compose, vinculada a loopback. |

Rotas de saúde e sincronização: `GET /healthz`, `GET /api/sync/version`, `GET /api/sync/snapshot`. Atualizações: `GET /updates/<arquivo>`. Painel: `/login` e `/admin`. API autenticada: `POST /api/auth/login`, `GET|POST /api/songs`, `GET|PUT|DELETE /api/songs/<numero>`. Edições de louvores no painel incrementam `app_metadata.data_version` na mesma transação.

## Banco de dados

- Semente: `data/projecao.sqlite`; conteúdo: 66 livros, 31.106 versículos, 757 louvores e 3.067 estrofes; versão de dados atual: 5.
- O desktop lê conteúdo pelo processo principal Electron/IPC e não oferece edição do catálogo. Edição de louvores é feita no painel do servidor.
- `scripts/prepare_database.py` valida e reconstrói a base a partir das fontes; `--force` é necessário para substituir conscientemente a semente.
- O conteúdo bíblico e a coletânea distribuídos devem respeitar as licenças correspondentes; confirme os direitos antes de nova redistribuição.

## Documentos do projeto

- [Manual do operador e suporte](docs/MANUAL-OPERACAO.md)
- [Checkpoint e decisões confirmadas](CHECKPOINT-PLANO.md)
- [Concepção inicial](Projeto%20proje%C3%A7%C3%A3o.md) — documento de origem; o estado implementado atual é descrito neste README e no manual.

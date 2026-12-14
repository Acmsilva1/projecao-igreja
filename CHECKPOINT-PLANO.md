# Checkpoint — Projeção Igreja

Data: 14/12/2026  
Estado: preparação de dados concluída; scaffold do app e catálogo de louvores iniciados. Ainda não há pacote portátil de distribuição.

## Objetivo
Aplicativo desktop Windows, offline, para operar louvores e Bíblia em uma janela de operador e projetar em uma janela separada. O SQLite-semente acompanha o app; no primeiro uso, é copiado para o diretório de dados do usuário antes de qualquer gravação.

## Decisão confirmada sobre o PPTX
A coletânea é oficial e já define a estrutura de projeção. Cada número/título identifica um louvor; os slides seguintes até o próximo marcador são suas estrofes. Preservar os slides em ordem, sem dividir, juntar ou reescrever estrofes. O número passa a ser o identificador do louvor.

## Dados validados e carregados

- `Biblia.json`: JSON UTF-8 válido; 66 livros; nomes e abreviações únicos; capítulos/versículos preenchidos; 31.106 versículos. Os nomes seguem a ordem 39 AT + 27 NT. SHA-256: `fc331dd8fddee4fb97facefadfe600caefca6ebc627f413c4b13147384b00f93b`.
- `Coletânea - Edição 2027 Projeção Oficial.pptx`: abre com `python-pptx`; 3.052 slides 16:9, todos com texto extraível. Há 754 marcadores sem repetição, de 00 a 827, com 74 lacunas de numeração. Cada marcador está em uma forma separada. O primeiro slide é a capa; os 3.051 slides seguintes foram associados aos 754 louvores até o marcador seguinte. O slide final foi associado ao louvor 827. Não foi encontrada forma de imagem nos slides; o pacote PPTX contém 5 recursos de mídia. SHA-256: `3d42f91e83ab5a00e6a920b452fbe60aa55535adff1ce8fb03e845ce0f59f14c`.
- O SQLite guarda o texto completo e as formas textuais de cada slide-fonte. No catálogo de projeção, cada slide permanece uma estrofe; a forma isolada de número/título e o rótulo de navegação `Índice` são metadados e não entram no texto da estrofe.
- Tradução/edição bíblica não identificada no arquivo. A licença da Bíblia e os direitos de distribuição da coletânea ainda precisam ser confirmados antes de incluir esses dados no executável distribuído.

## Base SQLite

- Banco-semente: `data/projecao.sqlite` (21.381.120 bytes); esquema versão 1 em `migrations/0001_initial.sql`.
- Conteúdo: 66 livros, 31.106 versículos, 754 louvores, 3.051 estrofes e 3.052 slides-fonte. FTS5 indexa Bíblia, louvores/estrofes e slides-fonte.
- Validação: `PRAGMA integrity_check = ok`; `PRAGMA foreign_key_check` sem erros; amostras João 3:16, louvor 00 e louvor 827 conferidas; nenhum slide importado vazio.
- `scripts/prepare_database.py` valida as fontes, reconstrói o banco temporário e só substitui a base existente com `--force`, depois das verificações.
- O app copia a base para `app.getPath('userData')`; não grava na pasta de instalação.

## App iniciado

- Electron + React + TypeScript; processo principal controla SQLite, estado ao vivo, IPC e janelas. O renderer não acessa Node ou SQLite diretamente.
- Preload tipado, `contextIsolation=true`, `sandbox=true`, `nodeIntegration=false`; novas janelas e navegação externa bloqueadas; CSP no app empacotado.
- Operador consulta e busca louvores por número, título e texto, seleciona louvor/estrofe e projeta explicitamente. O título do louvor acompanha cada estrofe projetada. Setas ←/→ avançam/retornam a estrofe ao vivo; Esc retorna a projeção ao standby sem fechar a janela. Setas não são capturadas em campos de texto.
- Janela de projeção é criada em monitor não principal; sem segundo monitor, não cobre o operador. A UI mostra status dos monitores e saída ao vivo. Sem imagem personalizada, o app lê o papel de parede do Windows pela configuração local e usa o cache transcoded como fallback. Uma imagem PNG/JPG/WEBP escolhida pelo operador prevalece, é copiada para `userData/assets`, salva no SQLite e reaplicada automaticamente.
- `npm install` gerou `package-lock.json`; `npm run build` passou após o catálogo e a interface de louvores.
- Correções de operação pedidas pelo usuário: atalhos Esc/setas, título persistente por estrofe, fundo padrão automático do Windows e opção de imagem local persistida. `node --check scripts/dev.mjs` e `npm run build` passaram; o uso de teclado e imagem ainda precisa ser conferido visualmente no culto/teste com projetor.
- `npm audit --omit=dev`: nenhuma vulnerabilidade em dependências de runtime. Audit completo reporta 11 moderadas e 1 alta em ferramentas de build/empacotamento, incluindo `tar` transitivo do `electron-builder`; zero críticas. Não executar empacotamento antes de revisar esta árvore de dependências.
- O Vite em porta aleatória foi verificado em `127.0.0.1:52747` e respondeu HTTP 200. A execução compilada via `npm run start` carrega a interface por `file://`; o fluxo de teste é `npm run dev` com porta efêmera. A inicialização Electron via ferramenta de execução deste ambiente foi bloqueada pelo ACL/AppContainer do Windows; o sandbox foi mantido e a ACE temporária foi removida. Não houve QA visual nem teste físico de monitores; o executável portátil ainda não foi empacotado.

## Próximas etapas

1. Revisar busca e projeção de louvores no app, incluindo acentos, repetição/ordem de estrofes e seleção que não altera o conteúdo ao vivo antes de Projetar.
2. Implementar modal e tela de leitura da Bíblia, com multisseleção de 1–3 versículos.
3. Implementar seleção de monitor, hotplug, standby configurável, temas e autoajuste de fonte.
4. Confirmar tradução/licenças, revisar recursos de mídia não usados e testar em Windows com dois monitores.
5. Empacotar o portátil após a revisão de segurança do builder e dos direitos dos dados.

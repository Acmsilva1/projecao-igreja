# Checkpoint — Projeção Igreja

Data: 16/12/2026
Estado: release 1.0.6 preparada para corrigir a instalação automática da atualização do app após o download, com reinício na nova versão. A release 1.0.5 anterior está no servidor de updates. Semente local e banco mestre estão na versão SQLite v5, com 757 louvores, 3.067 estrofes e integridade confirmada.

> Para o estado funcional e instruções atualizadas, consulte [README.md](README.md) e [Manual de operação](docs/MANUAL-OPERACAO.md). As seções históricas abaixo registram a origem e a validação das fontes; as etapas de MVP já concluídas não são pendências atuais.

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

## Estado atual do app

- Electron + React + TypeScript; processo principal controla SQLite, estado ao vivo, IPC e janelas. O renderer não acessa Node ou SQLite diretamente.
- Preload tipado, `contextIsolation=true`, `sandbox=true`, `nodeIntegration=false`; novas janelas e navegação externa bloqueadas; CSP no app empacotado.
- Operador consulta louvores por número/título/trecho. Busca numérica usa prefixo do número oficial, prioriza o número exato e limita a oito sugestões; não usa dígitos do título como correspondência numérica. O título acompanha as estrofes projetadas.
- Lista de reprodução ordena louvores. Play inicia pela estrofe 1; quando louvor está ao vivo, biblioteca/fila/busca ficam bloqueadas. Setas ←/→ avançam ou retornam; Esc retorna ao lobby.
- Bíblia possui filtros por livro/capítulo/versículo, seleção individual por play e multisseleção de até três versículos distintos. Multisseleção projeta seleção estática; setas não alteram esse conteúdo.
- Exclusão mútua de projeção: somente louvor ou Bíblia pode estar ao vivo. Durante Bíblia ao vivo, louvores podem ser preparados, mas o play é bloqueado; durante louvor ao vivo, Bíblia e preparação são bloqueadas.
- Tema de fundo e fonte são selecionados no cabeçalho e aplicam-se aos dois tipos de slide. Standby usa papel de parede do Windows sem texto sobreposto; janela auxiliar somente em monitor externo.
- Sync de dados e atualização do executável são fluxos separados. Dados atualizados por snapshot validado e troca em standby; no NSIS, **Atualizar agora** baixa com barra visível, instala ao terminar e reabre o app. Ao fechar durante o download, é preciso confirmar **Sim, atualizar**. Executável portátil não se autoatualiza.
- Janela de projeção é criada em monitor não principal; sem segundo monitor, não cobre o operador. A UI mostra status dos monitores e saída ao vivo. Sem imagem personalizada, o app lê o papel de parede do Windows pela configuração local e usa o cache transcoded como fallback. Uma imagem PNG/JPG/WEBP escolhida pelo operador prevalece, é copiada para `userData/assets`, salva no SQLite e reaplicada automaticamente.
- Versão documentada para esta publicação: 1.0.1. `npm test` (8 testes de servidor + 4 de sincronização), `npm run build` e verificação SQL direta da busca numérica foram aprovados localmente antes da preparação final do pacote.
- Correções de operação pedidas pelo usuário: atalhos Esc/setas, título persistente por estrofe, fundo padrão automático do Windows e opção de imagem local persistida. `node --check scripts/dev.mjs` e `npm run build` passaram; o uso de teclado e imagem ainda precisa ser conferido visualmente no culto/teste com projetor.
- `npm audit --omit=dev`: nenhuma vulnerabilidade em dependências de runtime. Audit completo reporta 11 moderadas e 1 alta em ferramentas de build/empacotamento, incluindo `tar` transitivo do `electron-builder`; zero críticas. Não executar empacotamento antes de revisar esta árvore de dependências.
- O Vite em porta aleatória foi verificado em `127.0.0.1:52747` e respondeu HTTP 200. A execução compilada via `npm run start` carrega a interface por `file://`; o fluxo de teste é `npm run dev` com porta efêmera. A inicialização Electron via ferramenta de execução deste ambiente foi bloqueada pelo ACL/AppContainer do Windows; o sandbox foi mantido e a ACE temporária foi removida. Não houve QA visual nem teste físico de monitores; o executável portátil ainda não foi empacotado.

## Próximas etapas

1. Fazer testes visuais em computador Windows com monitor auxiliar real e conferir hotplug/HDMI.
2. Revisar licenças de redistribuição das fontes de Bíblia e coletânea antes da entrega pública.
3. Evoluir regressões visuais/E2E para os fluxos de busca, bloqueios, multisseleção e atualização; testes automatizados atuais cobrem serviço e sincronização.
4. Validar download/instalação da versão 1.0.1 em uma instalação NSIS limpa e confirmar update servido pela VPS.

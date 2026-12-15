# Projeto — Sistema de projeção para igreja

> Concepção inicial de produto. A implementação evoluiu com decisões confirmadas durante o uso e já diverge de algumas propostas abaixo. Use [README.md](README.md) como arquitetura e comportamento atuais, [docs/MANUAL-OPERACAO.md](docs/MANUAL-OPERACAO.md) como instrução de uso e [CHECKPOINT-PLANO.md](CHECKPOINT-PLANO.md) para pendências. Em particular, a multisseleção bíblica agora seleciona até três versículos individuais (não necessariamente consecutivos); temas de fonte/fundo são compartilhados; fila, buscas e bloqueios seguem a regra assimétrica documentada.

## 1. Objetivo
Desenvolver um aplicativo desktop Windows, inspirado no fluxo operacional do Holyrics, com interface moderna, funcionamento integralmente offline e banco SQLite local. Priorizar louvores e Bíblia, sem reproduzir funcionalidades desnecessárias do Holyrics. O PowerPoint será fonte de importação, não dependência de execução.

## 2. Stack sugerida
- Electron + Node.js + TypeScript: processo principal, janelas, monitores, acesso ao banco e IPC.
- React + Tailwind CSS + shadcn/ui: interface do operador e renderização da projeção.
- SQLite (better-sqlite3, com rebuild para a ABI do Electron): persistência local, transações e FTS5 para pesquisa textual.
- Python + python-pptx: ferramenta de importação da coletânea durante desenvolvimento; preferir importador TypeScript com leitura OOXML/ZIP para distribuição sem Python instalado. Se Python for mantido em produção, empacotar o executável e testar sua distribuição.
- Electron Forge ou electron-builder: instalador Windows .exe; Vite para build; Vitest e Playwright para testes.
- Git e CI: lint, typecheck, testes, build e empacotamento Windows. Não usar Express, servidor HTTP, Docker ou serviços externos no runtime.

## 3. Arquitetura
```text
PPTX / Bíblia JSON -> Importadores -> Validação -> SQLite
                                              |
                                      Electron main
                                      /           \
                             IPC seguro          IPC seguro
                             Operador React      Projeção React
```
Processo principal como autoridade do estado ao vivo e do banco. Renderers sem acesso direto ao sistema de arquivos ou SQLite. Preload com contextBridge e API tipada, contextIsolation=true, nodeIntegration=false, sandbox=true; validar payloads e remetentes IPC. Não carregar conteúdo remoto. Usar caminhos app.getPath('userData') para banco e mídias persistentes; recursos empacotados somente leitura.

Estrutura sugerida:
```text
src/main/{windows,ipc,projection,database,importers,services}/
src/preload/
src/renderer/{operator,projection,components,features}/
src/shared/{contracts,schemas,types}/
migrations/
tests/{unit,integration,e2e}/
```

## 4. Monitores e motor de projeção
- Windows em modo Estender (Win+P). Detectar displays com Electron screen após app.ready. Permitir escolher monitor auxiliar nas configurações, persistir preferência e revalidar a cada abertura.
- Abrir janela do operador no monitor principal e BrowserWindow de projeção sem bordas, em tela cheia no monitor escolhido, sem menus, barra de tarefas ou ícones. Posicionar pelos bounds do display, inclusive coordenadas negativas; considerar DPI e resolução. Não roubar foco do operador.
- Ao iniciar, a projeção mostra imagem de standby escolhida pelo usuário. Manter janela aberta durante todo o culto; ESC troca conteúdo para standby, não fecha a janela. Fechar o aplicativo encerra ambas.
- Se não houver segundo monitor, não cobrir a interface do operador: avisar e oferecer prévia local. Em desconexão, suspender saída e solicitar reconexão/seleção; nunca projetar automaticamente sobre o operador. Ao reconectar, voltar ao standby por segurança.
- Motor único para louvor e Bíblia; mídia adicional fica para fase futura. Renderizar texto diretamente, não screenshots ou PPT em execução.
- Estados independentes: busca, prévia/seleção e conteúdo ao vivo. Alterar pesquisa ou capítulo não muda a saída até confirmação.
- Estado ao vivo discriminado: STANDBY | SONG | BIBLE. Snapshot imutável com conteúdo, referência, posição, tema e revisão. IPC envia snapshot inicial ao renderer pronto e atualizações ordenadas; evitar tela branca entre transições.
- Setas direita/esquerda avançam/retornam conteúdo ao vivo. ESC retorna ao standby preservando seleção. Não capturar setas quando digitando em campos; ESC fecha modal primeiro quando aberto (proposta a validar). Atalhos ativos no aplicativo, não globalmente no Windows.
- Último slide: permanece até novo comando; não retornar automaticamente ao standby. Prévia e indicador AO VIVO no operador.

## 5. Louvores
### Importação
Fonte: `Coletânea - Edição 2027 Projeção Oficial.pptx`. O usuário informa que as estrofes já estão separadas corretamente por slide. Preservar ordem, quebras de linha, acentos, repetições e refrões. Identificar número/título e limites de cada louvor pela estrutura real do PPTX; não assumir que cada slide é um louvor. Inspecionar slides, títulos, caixas de texto, grupos, layouts e ordem OOXML antes de definir parser. Não inventar letras nem dividir automaticamente estrofes já estruturadas. Sinalizar slides sem texto, ambíguos ou somente imagem para revisão.
- Gerar JSON intermediário com número, título e slides ordenados; validar antes de gravar.
- Importação em lote com prévia, relatório de novos/alterados/inalterados/conflitos e confirmação. Chave estável por coletânea + número ou identificador confirmado; preservar IDs, não duplicar. Não excluir músicas ausentes automaticamente. Backup antes da atualização, transação atômica, rollback em falha e importação idempotente.
- Não alterar pasta ou banco do Holyrics. Migração de dados existentes é opcional e depende de exportação suportada e inspeção real.
### Operação
Pesquisa por número, título ou trecho da letra, ignorando acentos e caixa. Seleção mostra miniaturas das estrofes na ordem original. Clique simples seleciona/pré-visualiza; botão Projetar ou duplo clique envia conteúdo; setas percorrem estrofes; ESC standby. Destaque separado de seleção e slide ao vivo.

## 6. Bíblia — UX definida
### Modal de busca
- Botão/lupa Buscar abre modal central com exatamente três campos: Livro, Capítulo, Versículo. Não usar grades de números dentro do modal.
- Livro: digitação com autocomplete local, aliases e fuzzy search, sem LLM ou internet. Ignorar acentos e caixa, reconhecer abreviações e livros numerados (1 Cor, II Cor etc.). `jo` prioriza João, mas permite Jó, Joel, Jonas e Josué; não confirmar ambiguidades silenciosamente. Tab aceita sugestão destacada e avança; teclado permite corrigir qualquer campo sem reiniciar busca. Sem necessidade de clicar em sugestões.
- Capítulo e versículo: números digitados manualmente; validar limites reais. Não avançar automaticamente após primeiro dígito, pois 1 pode virar 10.
- Livro omitido: reutilizar livro atual; se nenhum existir, exigir livro. Capítulo omitido: manter atual se mesmo livro; novo livro começa no capítulo 1. Versículo omitido: abrir capítulo completo; se informado, rolar até ele e destacar. Esta interpretação foi confirmada pelo usuário após uma formulação inicial contraditória sobre obrigatoriedade.
- Enter confirma localização e fecha modal, sem alterar projeção ao vivo. Projetar é ação separada. Novo livro via nova busca; mudar capítulo não exige reabrir modal.

### Tela de leitura
- Cabeçalho com livro, capítulo, tradução e lupa. Área principal à esquerda: capítulo completo em lista vertical, número e texto de cada versículo, rolagem e destaque da seleção. À direita: todos os capítulos reais do livro em grade compacta; clique troca capítulo imediatamente e carrega seus versículos. Não usar grade separada de versículos.
- Clique simples seleciona, duplo clique projeta; botão Projetar também disponível. Ao trocar capítulo, selecionar primeiro versículo como padrão sugerido, sem alterar conteúdo ao vivo.
- Prévia do conteúdo e indicação da referência ao vivo. Layout responsivo para diferentes resoluções desktop, tema escuro/claro, alto contraste, foco visível, atalhos acessíveis. Priorizar área de leitura e poucos cliques.

### Multisseleção consecutiva (requisito obrigatório)
- Flag `Multisseleção`, desativada por padrão: selecionar um versículo normalmente.
- Ao ativar, mostrar escolha exclusiva de 2 ou 3 versículos (1 já é modo padrão). Selecionar somente o versículo inicial; sistema destaca automaticamente os próximos 1 ou 2 consecutivos.
- Exemplo: selecionar João 3:16 com quantidade 3 destaca 16, 17, 18; projetar mostra os três simultaneamente em uma única tela cheia, com número antes de cada texto e referência João 3:16–18.
- Clique simples prepara grupo; duplo clique ou Projetar envia grupo inteiro. Mudar flag/quantidade não altera saída ao vivo até confirmação.
- Proposta: não atravessar capítulos automaticamente. Se não houver versículos suficientes, informar e bloquear projeção daquele grupo; permitir reduzir quantidade ou selecionar início anterior.
- Proposta: seta direita avança por grupos sem sobreposição (1–3 -> 4–6), esquerda retorna; no fim do capítulo permanecer no grupo atual se próximo grupo completo não existir. Validar essa regra com usuário; navegação simples também não atravessa capítulo automaticamente por padrão.
- ESC retorna ao standby preservando seleção e quantidade. Ajuste automático de fonte e quebras de linha; nunca truncar texto. Se três versículos muito longos não couberem acima do tamanho mínimo legível, avisar operador e oferecer reduzir quantidade; não cortar silenciosamente.
- Estado de seleção em memória: bookId, chapter, startVerse, quantity: 1|2|3. Flag deriva de quantity ou fica separada enquanto quantidade ainda não foi escolhida. Não criar tabela específica de multisseleção.

## 7. Modelo de dados sugerido
Usar migrations versionadas, foreign_keys=ON, índices, transações e constraints. WAL quando adequado; backup consistente pela API SQLite, não copiar apenas .db enquanto WAL ativo.
- collections(id, name, source_version)
- songs(id, collection_id, number, title, normalized_title, content_hash, updated_at), UNIQUE(collection_id, number) quando número estável confirmado.
- song_slides(id, song_id, position, text), UNIQUE(song_id, position), FK.
- bible_translations(id, code, name, license, source)
- bible_books(id, canonical_order, name, abbreviation, testament)
- bible_book_aliases(book_id, alias, normalized_alias)
- bible_verses(id, translation_id, book_id, chapter, verse, text), UNIQUE(translation_id, book_id, chapter, verse).
- themes(id, name, font_family, font_size, min_font_size, text_color, background_asset, alignment, padding, reference_style)
- settings(key, value_json)
- assets(id, relative_path, hash, mime_type)
- import_history(id, kind, source_name, source_hash, imported_at, status, summary_json)
- FTS5 para letras e versículos, sincronizado com tabelas por triggers ou reconstrução transacional; usar unicode61/remove_diacritics e parâmetros SQL. Busca de nomes com aliases e ranking determinístico.

## 8. Bíblia — aquisição e importação
Preferir JSON estruturado com tradução, livro, capítulo, versículo e texto. PDF/PPT não são fontes ideais. Verificar licença de redistribuição da edição específica antes de empacotar; não assumir que qualquer tradução disponível online é livre. Validar integridade, livros, numeração, duplicidades, lacunas e diferenças de versificação conforme edição. Não fabricar texto ausente. MVP com uma tradução licenciada; múltiplas traduções em evolução futura. Importar localmente e preservar metadados de origem.

## 9. Configurações e apresentação
Monitor alvo, imagem standby, fundo de louvor e Bíblia, fonte, cor, alinhamento, tamanho máximo/mínimo, margens de segurança, estilo de referência e numeração. Copiar imagens escolhidas para diretório gerenciado, não depender do caminho original. Prévia antes de aplicar. Standby com imagem em contain ou cover configurável. Projeção sem controles, cursor oculto quando apropriado, texto legível em 16:9 e 4:3; auto-fit baseado em medidas reais do DOM e resolução, sem overflow. Temas distintos por módulo. Backup/restauração de banco + assets + manifesto; validar versão e integridade antes de restaurar.

## 10. Contratos IPC sugeridos
`displays:list`, `displays:select`, `projection:getState`, `projection:showSong`, `projection:showBible`, `projection:next`, `projection:previous`, `projection:standby`, `projection:stateChanged`, `songs:search`, `songs:get`, `bible:searchBooks`, `bible:getChapters`, `bible:getChapter`, `bible:searchText`, `imports:preview`, `imports:commit`, `settings:get`, `settings:update`, `backup:create`, `backup:restore`. Usar schemas compartilhados (ex. Zod), erros tipados, queries parametrizadas e canais explicitamente permitidos. Nunca expor IPC genérico ou execução de comandos arbitrários.

## 11. Atalhos sugeridos
F1 louvores, F2 Bíblia, F3 busca; Enter confirma modal ou projeta quando seleção está em foco fora do modal; setas navegam ao vivo fora de campos editáveis; ESC standby fora do modal. Duplo clique projeta. Histórico, fila de apresentação e pesquisa textual bíblica completa podem entrar após MVP. Não implementar atalhos globais sem necessidade.

## 12. Plano de implementação
1. Inspecionar PPTX real e fonte bíblica; documentar formato, licença e amostras. Criar fixtures sem dados inventados como produção.
2. Scaffold Electron/React/TS, IPC seguro, SQLite e migrations. Criar duas janelas, seleção de monitor e standby.
3. Motor de projeção e testes de estado, setas, ESC e desconexão de monitor.
4. Importador PPTX, validação, relatório e atualização idempotente. Tela de louvores com pesquisa e estrofes.
5. Importador Bíblia JSON, modal autocomplete, lista de capítulo e navegação lateral.
6. Multisseleção 2/3, renderização numerada e auto-fit; testar limites de capítulo e textos longos.
7. Configurações, backup/restauração, acessibilidade e polimento visual.
8. Empacotar instalador Windows, testar offline em máquina limpa e em dois monitores reais; entregar manual curto e instruções de build.

## 13. Critérios de aceite e testes
- Abrir app com dois monitores: standby aparece somente no auxiliar; sem segundo monitor, operador continua utilizável.
- Projetar louvor, avançar/voltar mantendo ordem PPTX; ESC standby sem fechar janela; sem PowerPoint instalado.
- Importar mesma coletânea duas vezes sem duplicar; falha não deixa atualização parcial; preservar IDs e quebras de linha.
- Buscar `jo`, confirmar João por teclado, digitar capítulo 3 e versículo 16; abrir lista no ponto correto. Corrigir capítulo sem reiniciar busca. Omitir versículo abre capítulo inteiro.
- Trocar capítulo pela lateral sem alterar conteúdo ao vivo; novo livro via modal.
- Multisseleção desligada projeta 1; ligada com 2/3 projeta exatamente N consecutivos com numeração e referência correta. Bloquear grupo incompleto; testar setas, ESC e mudança de flag sem afetar live.
- Textos longos sem corte; testar 720p, 1080p, 4K, DPI distintos e monitor à esquerda do principal. Testar hotplug, reinício e restauração.
- Testar banco e busca offline, instalador em Windows limpo, sem Python externo se importador empacotado/nativo. Verificar que nenhuma chamada de rede é necessária.
- Testes unitários: parser, normalização, aliases, validação de referência, seleção de intervalos, reducer do motor. Integração: SQLite, migrations, importação, IPC. E2E: fluxos operador/projeção. QA físico de monitores obrigatório.

## 14. Limites e decisões pendentes
- Arquivo PPTX e Bíblia JSON não foram inspecionados nesta elaboração; parser e licença dependem dos arquivos reais. Não afirmar compatibilidade antes dos testes.
- Tecnologia interna e esquema nativo do Holyrics não confirmados; não são necessários para o novo app.
- Confirmar nome do aplicativo, identidade visual, tradução bíblica, comportamento de ESC com modal, setas por grupo, fim de capítulo, fonte mínima e layout de standby.
- MVP não inclui streaming, transmissão remota, agenda, vídeo, áudio, sincronização em nuvem ou clonagem completa do Holyrics.
- Não alterar arquivos da instalação atual da igreja. Validar novo app em paralelo antes de uso em culto.

## 15. Orientação ao agente de desenvolvimento
Implementar incrementalmente, sem inventar requisitos nem dados bíblicos. Registrar decisões e dúvidas em README/ADR. Antes de codificar importadores, inspecionar fontes reais e produzir relatório de estrutura. Manter módulos desacoplados, tipos compartilhados, migrations, testes e documentação. Entregar código executável, instruções de instalação/build e evidências de testes; distinguir testes automatizados de validação física ainda pendente. Priorizar confiabilidade operacional e simplicidade sobre funcionalidades extras.

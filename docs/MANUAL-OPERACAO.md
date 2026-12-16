# Manual de operação — Projeção Igreja

## 1. Preparação do computador

Use Windows em modo **Estender** e conecte o monitor/TV destinado à projeção antes de abrir o app. A janela de projeção ocupa o monitor auxiliar; a janela do operador permanece no principal. Se não houver monitor auxiliar, use a prévia do painel para conferir a saída. Ao desconectar o monitor auxiliar, a projeção encerra por segurança.

O instalador NSIS mostra uma tela de boas-vindas com a finalidade do app, os requisitos da primeira sincronização e o funcionamento offline posterior; a instalação só começa ao clicar em **Próximo**. Instala para o usuário atual, não pede escolha de pasta e cria os atalhos padrão do Windows. O banco ativo fica na pasta de dados do usuário, fora da pasta de instalação. Não há pacote portátil.

## 2. Cabeçalho e visual da projeção

- **Louvores / Bíblia / Estudos / Templates:** alterna as áreas do operador.
- **Templates:** reúne os quatro temas azuis de projeção e o aviso de espera. A tarja de título dos louvores fica fixa sobre qualquer tema; a seleção de tema e fonte vale para louvores e Bíblia.
- **Aviso de espera:** em Templates, escolha o papel de parede do notebook ou um arquivo PDF/PPTX local para manter na tela auxiliar enquanto o conteúdo não está ao vivo. A escolha fica salva neste dispositivo.
- **Fontes:** escolhe a tipografia usada nas projeções de louvores e Bíblia.
- Contadores mostram a quantidade local de louvores e livros bíblicos. O estado “conteúdo ao vivo” indica que algo está sendo projetado.

No standby, a janela auxiliar mostra o papel de parede ou o aviso escolhido em Templates. A prévia interna do operador mostra o resultado do slide atual.

## 3. Operar louvores

1. Digite número, título ou trecho na busca.
2. Selecione uma sugestão para abrir a prévia da estrofe inicial.
3. Use as setas/controles de estrofe para conferir o conteúdo. Isso prepara a prévia e não troca o slide ao vivo.
4. Adicione o louvor à lista de reprodução. A lista mantém a ordem escolhida; use **Limpar** para apagar a fila inteira.
5. Clique no play do item da lista para iniciar a projeção sempre pela estrofe 1.

### Regras da busca por número

- Até oito sugestões por consulta.
- Consulta apenas numérica faz correspondência pelo começo do número oficial, sem procurar esses dígitos dentro do título.
- Número exato tem prioridade; depois vêm os números que começam com o mesmo prefixo, em ordem numérica. Exemplo: `11` prioriza `11` e pode sugerir `110`, `111` etc. `1` pode sugerir `10`–`19`, `100`–`199` e outros prefixos compatíveis, dentro do limite de oito.
- Zeros à esquerda são aceitos: `01` encontra o louvor `1`.
- Consulta com letras continua pesquisando título/trecho e também aceita o código numérico quando aplicável.

Durante um louvor ao vivo, a busca, a seleção, a lista e os controles de preparação ficam bloqueados; a seta ←/→ navega no louvor projetado e Esc volta ao lobby. Isso evita alterar a fila ou a tela ao vivo acidentalmente.

## 4. Operar Bíblia

1. Escolha livro, capítulo e versículo nos filtros. A confirmação do campo numérico ocorre com Enter.
2. O capítulo abre na lista e rola até o versículo escolhido.
3. Para projetar apenas um, use o botão de play ao lado do versículo.
4. Para projetar versículos não consecutivos, ative **Multisseleção**, marque até três versículos e acione o play. A projeção contém exatamente os versículos marcados, por exemplo 1, 10 e 20.
5. Multisseleção é estática: as setas não trocam a seleção nem avançam os slides. Encerre com Esc.

Uma projeção bíblica individual pode ser substituída por outro versículo individual clicando no play do versículo escolhido. Enquanto a Bíblia estiver ao vivo, é possível pesquisar louvores e ajustar a lista de reprodução, mas o play dos louvores fica bloqueado. Uma seleção múltipla ativa permanece sem navegação por setas.

## 5. Estudos

Na aba **Estudos**, use **Pesquisar** para abrir um PDF ou PPTX do computador. Confira a prévia, navegue entre os slides com ←/→ e use **Projetar** para enviar o conteúdo à tela auxiliar. A escala preserva o formato do slide e o ajusta à área disponível.

## 6. Controles ao vivo

| Ação | Resultado |
| --- | --- |
| ← / → | Volta/avança uma estrofe do louvor ou versículo bíblico individual ao vivo. Não atua em campos de texto nem em seleção bíblica múltipla. |
| Esc | Encerra o conteúdo ao vivo e retorna ao lobby/standby, preservando a preparação do operador. |
| Encerrar projeção | Mesmo efeito de Esc. |
| Fechar janela (X) | Abre a confirmação de fechamento. Se houver versão do app pronta/disponível, permite iniciar a atualização e acompanhar o download antes de fechar. |

Somente uma fonte de conteúdo fica ao vivo por vez. Um louvor não substitui uma passagem bíblica e uma passagem não substitui um louvor diretamente; encerre a projeção atual primeiro.

## 7. Atualizações e modo offline

### Biblioteca (dados)

Ao detectar conteúdo novo, o app oferece **Atualizar dados** com progresso visível. O arquivo é verificado antes da troca e só entra em uso em standby. Se estiver projetando, a cópia fica pendente até Esc. Falha de rede ou arquivo inválido mantém a última base local e o app continua funcionando offline.

### Aplicativo (versão)

O canal é verificado ao abrir e periodicamente. Ao clicar em **Atualizar agora**, o aplicativo permanece aberto, mostra o progresso e, ao concluir o download, inicia a instalação e reabre na nova versão. Ao fechar a janela durante um download, confirme **Sim, atualizar** para aguardar o término antes da instalação e reabertura. É necessário manter a internet conectada até a conclusão. O app não instala uma atualização do executável no meio da projeção sem a ação do operador.

## 8. Resolução de problemas

- **TV sem imagem:** confirme Windows + P em “Estender”, cabo/porta HDMI selecionada e monitor detectado pelo Windows. Reabra a janela auxiliar depois de reconectar.
- **App em modo offline:** isso é esperado sem rede; confira o status da sincronização. A cópia local continua utilizável.
- **Busca não retorna número esperado:** digite somente os dígitos do número; a lista é limitada a oito, com número exato primeiro e prefixos depois. Acrescente mais dígitos para restringir.
- **Atualização não conclui:** mantenha o computador conectado à internet, reabra o app e tente novamente. Se os dados locais já estão disponíveis, a projeção pode continuar offline.
- **Texto parece pequeno ou cortado:** confira o tamanho da janela auxiliar/resolução e a prévia no operador; os slides ajustam o tamanho do texto ao conteúdo e à área disponível.

## 9. Notas de suporte

O desktop não edita louvores. Alterações editoriais são feitas no painel web do servidor e chegam pelo snapshot completo. A fila de reprodução é estado do operador e não é a fonte permanente do catálogo. Não apague a pasta de dados do usuário para solucionar problemas sem antes preservar preferências locais e conteúdo relevante.

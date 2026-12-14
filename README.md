# Projeção Igreja

Aplicativo desktop offline para operar louvores e Bíblia em uma tela de projeção separada.

## Estado atual

O primeiro scaffold Electron + React + TypeScript está no lugar. A tela do operador consulta a base SQLite local por IPC tipado; o renderer não acessa arquivos, Node.js nem SQLite diretamente. A janela de projeção abre em um monitor secundário quando disponível e começa em standby.

A Bíblia e os slides oficiais da coletânea estão na base local. O número identifica cada louvor, e seus slides seguintes são as estrofes oficiais. O importador preserva a sequência e não divide ou reescreve estrofes. Consulte [CHECKPOINT-PLANO.md](CHECKPOINT-PLANO.md) para as validações e pendências.

## Desenvolvimento

Requisitos: Node.js 24+, npm 11+, Python 3 e `python-pptx` somente para reconstruir a base a partir dos arquivos de origem.

```powershell
npm install
npm run dev
```

No Windows, execute `npm run dev` para abrir o app localmente. O Vite escolhe uma porta aleatória vinculada apenas a `127.0.0.1` e informa essa porta ao Electron. Requer Node.js/npm e dependências instaladas. O executável portátil de distribuição ainda será gerado em etapa posterior.

Sem imagem personalizada, o app usa automaticamente o papel de parede atual do Windows como standby. Em **Imagem de fundo**, uma imagem local pode substituir esse padrão; o app copia para os dados do usuário e reaplica nas próximas inicializações (PNG/JPG/WEBP até 25 MB).

Build local:

```powershell
npm run build
```

O build Windows portátil está definido em `npm run package:win`. A distribuição dos dados bíblicos e da coletânea depende da confirmação de licença/direitos.

## Banco de dados

- Migração inicial: [migrations/0001_initial.sql](migrations/0001_initial.sql)
- Gerador e validador dos dados: [scripts/prepare_database.py](scripts/prepare_database.py)
- Base-semente: `data/projecao.sqlite`

Para substituir conscientemente uma base-semente já existente, use `python scripts/prepare_database.py --force`; o banco é reconstruído em arquivo temporário e só substituído depois de passar as validações.

O executável deve copiar a base-semente para o diretório de dados do usuário antes de gravar alterações. A pasta de instalação não é gravável nem deve guardar dados operacionais.

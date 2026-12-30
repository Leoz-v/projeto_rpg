# Sistema de RPG (VTT Próprio)

Virtual tabletop (VTT) desktop para jogar campanhas de D&D entre amigos. Projeto pessoal: o objetivo é um sistema **sólido, previsível e totalmente sob nosso controle**, sem depender do ecossistema de módulos do Foundry.

Este arquivo tem só o que vale para qualquer tarefa. Os detalhes de cada área ficam no guia da pasta dela.

## Guias por área

**Leia o guia antes de trabalhar na área**, mesmo que a sua ferramenta não o carregue sozinha. Uma funcionalidade que atravessa o app usa mais de um.

| Área | Guia |
| --- | --- |
| Host, sessão, rede, banco, assets, visão, combate, tokens, releases | [`src/main/CLAUDE.md`](src/main/CLAUDE.md) |
| Importação do Compendium Studio e cópia `.vttbackup` | [`src/main/compendium-studio/CLAUDE.md`](src/main/compendium-studio/CLAUDE.md) |
| Motor de regras, modelo de dados, regras de D&D 2024 | [`packages/rules-engine/CLAUDE.md`](packages/rules-engine/CLAUDE.md) |
| Interface da mesa, efeitos no mapa, luzes, tutorial | [`src/renderer/CLAUDE.md`](src/renderer/CLAUDE.md) |
| Fichas (personagem, NPC, item, magia, encontro) | [`src/renderer/src/tidy/CLAUDE.md`](src/renderer/src/tidy/CLAUDE.md) e [`AGENTS.md`](src/renderer/src/tidy/AGENTS.md) |
| Compêndio e editor de homebrew | [`src/renderer/src/components/content/CLAUDE.md`](src/renderer/src/components/content/CLAUDE.md) |
| Mapas e editor 3D | [`src/renderer/src/canvas3d/CLAUDE.md`](src/renderer/src/canvas3d/CLAUDE.md) |
| Dados 3D | [`src/renderer/src/dice/CLAUDE.md`](src/renderer/src/dice/CLAUDE.md) |
| Testes de ponta a ponta | [`e2e/CLAUDE.md`](e2e/CLAUDE.md) |

Contratos e especificações em `docs/`:

- [`network-protocol.md`](docs/network-protocol.md): contrato fechado das mensagens entre Host e clientes. É um índice curto, que aponta o arquivo de `docs/protocol/` de cada área. Os schemas em `src/shared/` seguem exatamente esse contrato.
- [`effects-spec.md`](docs/effects-spec.md): catálogo fechado dos tipos de efeito.
- **Não inventar** mensagens ou tipos de efeito fora deles. Precisou de um novo? Primeiro atualizar o documento, depois o código.
- [`decisions/`](docs/decisions/): notas de decisão, citadas como "nota NNNN". [`roadmap.md`](docs/historico/roadmap.md): histórico encerrado, não é fila de trabalho.
- [`design/DESIGN.md`](design/DESIGN.md): navegação e estilos.

## Evolução do Projeto

A documentação é **viva**: descreve o estado atual das decisões, não um contrato imutável.

- **Instruções do usuário têm prioridade.** Se um pedido contradiz este arquivo ou um guia, apontar o conflito, confirmar com o usuário e então seguir o pedido. Nunca recusar nem contornar a regra silenciosamente.
- **Mudou uma decisão, atualiza a documentação na mesma tarefa.** O detalhe vai para o guia da área; este arquivo só muda quando a regra vale para o projeto inteiro. Nenhum deles deve descrever algo que o código não faz mais.
- **Guias curtos:** uma ou duas frases por decisão, com o que é preciso saber para não errar, e o número da nota. A explicação completa fica na nota. Manter este arquivo abaixo de 15 KB (nota 0385).
- **Registro de decisões em `docs/decisions/`:** toda mudança relevante gera uma nota curta `NNNN-titulo.md` com contexto, decisão, alternativas descartadas e consequências. Notas antigas não são apagadas; uma decisão revertida ganha nova nota que a substitui. Usar identificadores únicos e conferir duplicidades conforme `CONTRIBUTING.md`.
- **Princípios vs. escolhas atuais:** os princípios (🔒) são a essência do projeto; mudá-los exige discussão explícita com o usuário, nota em `docs/decisions/` e revisão do impacto. Todo o resto (bibliotecas, pastas, catálogo de efeitos, formato das mensagens) pode ser trocado quando o usuário pedir, seguindo as regras acima.
- **Ao mudar algo que outra parte do sistema assume** (schema, protocolo, banco): incrementar a versão correspondente (`PROTOCOL_VERSION`; no banco, uma migração nova em `src/main/db/`, que já sobe `APP_DB_SCHEMA_VERSION`, `CAMPAIGN_DB_SCHEMA_VERSION` ou `STUDIO_DB_SCHEMA_VERSION`), criar migração quando aplicável e ajustar testes e fixtures.

### 🔒 Princípios

1. A ficha é sempre derivada das escolhas; nunca se editam valores finais à mão.
2. O Host é a autoridade da sessão (estado, regras e dados rolados).
3. Regras de D&D vivem só no motor de regras (`packages/rules-engine`), isolado de UI, Electron e Node; o resto do app só orquestra e faz I/O.
4. Conteúdo, regras e efeitos são dados declarativos e validados, interpretados por um único motor.
5. Sem dependência de nuvem para jogar nem de módulos externos do Foundry; bibliotecas e a ficha integrada fazem parte da distribuição do app.
6. O app só distribui conteúdo oficial do SRD (licença CC-BY 4.0). Outro conteúdo entra pelo usuário, à mão no editor de conteúdo, como homebrew da campanha dele (nota 0084).

## Problemas que o Projeto Precisa Resolver

Dores que tivemos com Roll20, Foundry e Fantasy Grounds — todo design deve atacá-las:

1. **Ferramentas "janky"** → poucas funcionalidades, mas robustas, responsivas e testadas.
2. **Automações que falham** → automação assistida, previsível e sempre com override manual do mestre.
3. **Criar tokens de inimigos é trabalhoso** → token nasce direto da ficha do monstro no compêndio.
4. **Importar itens/objetos para fichas falha** → itens carregam seus efeitos declarativos e funcionam ao serem adicionados/equipados.
5. **Criação de ficha e subida de nível incompletas** (resistências, magias, características faltando) → ficha **sempre derivada** das escolhas, nunca copiada ou editada manualmente nos valores finais.

## Arquitetura em resumo

- **Electron** + **TypeScript estrito**, build com **electron-vite**, pacote com **electron-builder** (Windows e Linux; sem Mac, nota 0233; escolha do Electron na nota 0001). Monorepo **pnpm workspaces** com `node-linker=hoisted` no `.npmrc` (exigido pelo electron-builder).
- **Main (`src/main/`, Node):** rede, SQLite, assets, atualizações e o executor da sessão do Host. Só orquestra: chama o motor, não implementa regras.
- **Preload (`src/preload/`):** ponte mínima e tipada via `contextBridge`.
- **Renderer (`src/renderer/`):** React + PixiJS v8 (2D em `canvas/`, 3D com `@pixi/3d` em `canvas3d/`), desacoplado da árvore do React. Sem acesso a Node.
- **Motor (`packages/rules-engine/`):** TypeScript puro. O renderer e `src/shared/` importam só dos subcaminhos (`rules-engine/math` etc.), nunca de `rules-engine`, para o compêndio não entrar no pacote da tela (nota 0266).
- **Compartilhado (`src/shared/`):** tipos e schemas Zod da rede e do IPC, e versões.
- **Host é a autoridade:** guarda a campanha, resolve as regras, **rola todos os dados** e transmite o resultado já filtrado para cada jogador. Clientes só enviam `Intent`. O mestre usa o mesmo fluxo, sem atalhos:
  `renderer (cliente) -> IPC -> main (cliente) -> WS -> main (Host) -> rules-engine -> WS broadcast -> main -> IPC -> renderers`
- **Segurança do Electron (obrigatório):** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, Content Security Policy restritiva no renderer, e todo payload de IPC e de rede validado com Zod no processo main.
- **Identidades:** `monsterId` é a definição compartilhada do compêndio, nunca chave de estado de combate; `tokenId` é a criatura na mesa, com PV, condições e recursos próprios; `characterId` é o personagem, compartilhado por todos os tokens vinculados. Detalhes e testes exigidos no guia do main.
- **Coordenadas do mapa:** unidades lógicas do grid (`1 célula = 5 ft = 100 unidades de mundo`), nunca pixels de tela.

Outras pastas: `e2e/` (Playwright), `scripts/` (ferramentas do workspace), `design/` (guia visual), `resources/` (modelos 3D embutidos).

## Conteúdo e licenças

- **Base:** **SRD 5.2.1** (regras de D&D 2024, licença CC-BY 4.0). O compêndio do SRD vem embutido no app, com a atribuição exigida pela CC-BY 4.0 visível na tela "Sobre" (`components/About.tsx`) e no `NOTICE`.
- **Licenças (nota 0046):** código sob **MIT** (`LICENSE`); o conteúdo do SRD (`srd/data/`, `srd-source/`) continua sob CC-BY 4.0. Textos para o público dizem "compatível com a 5ª edição / SRD 5.2.1": a licença do SRD não cobre as marcas da Wizards of the Coast.
- **Nunca** incluir no app ou no repositório conteúdo de livros oficiais fora do SRD. Conteúdo adicional é homebrew que o usuário cria no app (inclusive de livros que tiver); as automações dele são dados declarativos, sem scripts (nota 0084).

## Testes

- **Vitest** em todo o workspace; ponta a ponta com **Playwright** em `e2e/`.
- Toda regra, condição, maestria ou efeito novo vem com teste unitário.
- Testes de integração do processo main para migrações SQLite, hash SHA-256 de assets e handshake de protocolo.

## Comandos

*(Nota: a versão do pnpm está fixada em `packageManager` no `package.json` raiz; qualquer pnpm recente troca sozinho para ela dentro do projeto (sem Corepack, nota 0024). O filtro `rules-engine` depende do campo `name` do `package.json` do pacote ser exatamente `rules-engine`. O TypeScript fica em `~6.0` enquanto o typescript-eslint não suportar a 7.)*

```bash
# Instalar dependências
pnpm install

# Desenvolvimento (electron-vite com hot reload)
pnpm dev

# Testes do motor de regras
pnpm --filter rules-engine test

# Todos os testes do workspace
pnpm test

# Testes de ponta a ponta (gera o build e abre o app)
pnpm test:e2e

# Checagem de tipos (4 projetos em paralelo) e lint em todo o workspace
pnpm typecheck && pnpm lint

# Durante o trabalho: typecheck, lint e testes ligados ao que mudou, com saída curta
pnpm check:changed

# Próximo número livre de nota e de protocolo, contando os PRs abertos
pnpm next-numbers

# Lint completo, sem cache, em processos isolados (CI; notas 0249 e 0304)
pnpm lint:full

# Um arquivo de ponta a ponta, depois de `pnpm exec electron-vite build`
pnpm exec playwright test e2e/content.spec.ts

# Build e empacotamento local (electron-builder)
pnpm build
```

**Antes de encerrar qualquer tarefa:** rodar typecheck, lint e os testes da área alterada, e só considerar concluído com tudo verde.

## Convenções e Restrições Rígidas

- **TypeScript estrito** (`strict: true`, `noUncheckedIndexedAccess: true`) em todo o projeto. Proibido usar `any` ou `@ts-ignore`.
- **Idioma:** interface em português (`pt-BR`); código, identificadores, schemas e commits em inglês.
- **Linguagens:** o código do app é só TypeScript. Ferramentas de desenvolvimento fora do build (ex.: importação do SRD em `srd-source/tools/`) podem usar Python (nota 0008).
- **Colaboração:** o projeto tem vários contribuidores (ver `CONTRIBUTING.md`). Commits no estilo `feat:`/`fix:`/`docs:`/`test:`/`refactor:`/`chore:`, uma branch por mudança e PR para a `main`. Fins de linha normalizados em LF (`.gitattributes`). Contribuições entram sob a licença MIT.
- **Fronteira inviolável do motor:** nunca importar `react`, `pixi.js`, `electron` ou módulos `node:*` dentro de `packages/rules-engine`. Nunca implementar regras de D&D fora dele.
- **Fronteira dos processos:** o renderer nunca importa `electron` nem módulos do Node; tudo passa pela API exposta no preload. SQLite, sistema de arquivos e rede só no processo main.
- **Sem mutação direta no cliente:** componentes React nunca alteram estado da campanha diretamente; sempre despacham uma `Intent`.
- **Contratos fechados:** mensagens de rede e tipos de efeito só existem se estiverem em `docs/`.
- **Erros tratados:** no processo main, nunca deixar exceções derrubarem a sessão; erros de IPC e de rede são convertidos em respostas tipadas e serializáveis.
- **Escopo disciplinado:** implementar o pedido atual, sem abstrações especulativas nem tarefas não solicitadas. O roadmap histórico não restringe novas funcionalidades. Registrar decisões relevantes conforme "Evolução do Projeto".
- **Trabalho de interface com o Claude Code:** antes de criar, mudar ou revisar componentes, CSS, layout ou acessibilidade do renderer, carregar a skill `ui-ux-pro-max` (plugin compartilhado em `.claude/settings.json`). As recomendações dela seguem estas convenções: não trocam a stack (ex.: Tailwind ou shadcn/ui) sem a decisão do usuário.
- **Estas restrições valem até serem mudadas:** qualquer uma pode ser revista a pedido do usuário, seguindo as regras de "Evolução do Projeto".
- **Documentação modular:** detalhes nos guias por área e especificações extensas em `docs/`, para não inflar este arquivo.

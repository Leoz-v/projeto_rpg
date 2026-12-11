# Sistema de RPG (VTT Próprio)

Virtual tabletop (VTT) desktop para jogar campanhas de D&D entre amigos. Projeto pessoal: o objetivo é um sistema **sólido, previsível e totalmente sob nosso controle**, sem depender do ecossistema de módulos do Foundry. A ficha usa um fork dedicado do Tidy 5e Sheets sob controle do projeto (nota 0118).

## Evolução do Projeto

Este documento é **vivo**: a direção do projeto pode mudar e novas funcionalidades serão adicionadas. Ele descreve o estado atual das decisões, não um contrato imutável.

- **Instruções do usuário têm prioridade.** Se um pedido contradiz este arquivo, apontar o conflito, confirmar com o usuário e então seguir o pedido. Nunca recusar nem contornar a regra silenciosamente.
- **Mudou uma decisão, atualiza este arquivo na mesma tarefa.** Mudança de arquitetura, stack ou convenção → atualiza a seção correspondente, junto com o código. O roadmap original está encerrado; seu histórico permanece em `docs/roadmap.md`, sem duplicação neste arquivo. Este arquivo nunca deve descrever algo que o código não faz mais.
- **Registro de decisões em `docs/decisions/`:** toda mudança relevante gera uma nota curta `NNNN-titulo.md` (ex.: `0003-trocar-pixijs.md`) com: contexto, decisão, alternativas descartadas e consequências. Notas antigas não são apagadas; uma decisão revertida ganha nova nota que a substitui. Usar identificadores únicos e conferir duplicidades conforme `CONTRIBUTING.md`.
- **Princípios vs. escolhas atuais:**
  - **Princípios** (marcados com 🔒 neste arquivo): a essência do projeto. Mudá-los é possível, mas exige discussão explícita com o usuário, nota em `docs/decisions/` e revisão do impacto no resto do sistema.
  - **Escolhas atuais** (todo o resto: bibliotecas, ordem das fases, estrutura de pastas, catálogo de efeitos, formato das mensagens): podem ser trocadas livremente quando o usuário pedir, seguindo as regras acima.
- **Ao mudar algo que outra parte do sistema assume** (schema, protocolo, banco): incrementar a versão correspondente (`PROTOCOL_VERSION`; no banco, uma migração nova em `src/main/db/`, que já sobe `APP_DB_SCHEMA_VERSION` ou `CAMPAIGN_DB_SCHEMA_VERSION`), criar migração quando aplicável e ajustar testes e fixtures.

### 🔒 Princípios

1. A ficha é sempre derivada das escolhas; nunca se editam valores finais à mão.
2. O Host é a autoridade da sessão (estado, regras e dados rolados).
3. Regras de D&D vivem só no motor de regras (`packages/rules-engine`), isolado de UI, Electron e Node; o resto do app só orquestra e faz I/O.
4. Conteúdo, regras e efeitos são dados declarativos e validados, interpretados por um único motor.
5. Sem dependência de nuvem para jogar nem de módulos externos do Foundry; bibliotecas e o fork dedicado da ficha fazem parte da distribuição do app.
6. O app só distribui conteúdo oficial do SRD (licença CC-BY 4.0). Outro conteúdo entra pelo usuário, à mão no editor de conteúdo, como homebrew da campanha dele (nota 0084).

## Problemas que o Projeto Precisa Resolver

Dores que tivemos com Roll20, Foundry e Fantasy Grounds — todo design deve atacá-las:

1. **Ferramentas "janky"** → poucas funcionalidades, mas robustas, responsivas e testadas.
2. **Automações que falham** → automação assistida, previsível e sempre com override manual do mestre.
3. **Criar tokens de inimigos é trabalhoso** → token nasce direto da ficha do monstro no compêndio.
4. **Importar itens/objetos para fichas falha** → itens carregam seus efeitos declarativos e funcionam ao serem adicionados/equipados.
5. **Criação de ficha e subida de nível incompletas** (resistências, magias, características faltando) → ficha **sempre derivada** das escolhas, nunca copiada ou editada manualmente nos valores finais.

## Stack e Decisões de Arquitetura

- **App desktop com Electron** (versão estável mais recente), tudo em **TypeScript estrito**. Build com **electron-vite**, empacotamento com **electron-builder**.
  - Motivo da escolha (vs. Tauri): uma só linguagem de ponta a ponta, motor de regras rodando no mesmo processo do servidor do Host e Chromium embutido (renderização WebGL idêntica em Windows, Linux e Mac). Ver `docs/decisions/0001-electron-em-vez-de-tauri.md`.
- **UI:** React + TypeScript. **Canvas do mapa:** PixiJS v8 (2D em `canvas/` e 3D com `@pixi/3d` em `canvas3d/`), desacoplado da árvore de componentes React.
- **Monorepo com pnpm workspaces** (`pnpm-workspace.yaml` na raiz). Usar `node-linker=hoisted` no `.npmrc` (exigido pelo electron-builder com pnpm).
- **Divisão de responsabilidades por processo:**
  - **Processo main (`src/main/`, Node):** infraestrutura e orquestração — servidor/cliente WebSocket, acesso ao SQLite, cache de assets por SHA-256, protocolo customizado `vtt-asset://`, auto-updater e o **executor da sessão do Host** (recebe `Intent`, chama o motor de regras, persiste e transmite o resultado). **Não implementa regras de D&D**, só chama o motor.
  - **Preload (`src/preload/`):** ponte mínima e tipada entre main e renderer via `contextBridge`. Nada além de expor a API de IPC.
  - **Renderer (`src/renderer/`):** interface reativa (`pt-BR`), renderização do mapa PixiJS e despacho de intenções. Sem acesso a Node.
  - **Motor de regras (`packages/rules-engine/`, nome do pacote: `rules-engine`):** TypeScript puro, sem dependência de UI, Electron ou APIs do Node. Contém schemas Zod, cálculo de ficha derivada, resolução de ações/efeitos e gerador de RNG auditável/injetável. Exporta `rules-engine` (tudo, incluindo o compêndio), `rules-engine/schemas` (só os schemas), `rules-engine/space` (espaço por tamanho de criatura), `rules-engine/areas` (áreas de efeito no grid), `rules-engine/hit-points` (PV atuais), `rules-engine/rest` (Dados de Vida), `rules-engine/spell-slots` (espaços de magia), `rules-engine/resources` (usos de recursos), `rules-engine/monster-uses` (usos limitados de monstros), `rules-engine/multiattack` (Multiattack), `rules-engine/vision` (visão e iluminação), `rules-engine/inspiration` (dados de inspiração), `rules-engine/damage-reactions` (reações ao dano), `rules-engine/metamagic` (Metamagic), `rules-engine/forms` (formas e Shape-Shift), `rules-engine/encounters` (orçamento de XP dos encontros), `rules-engine/travel` (viagem) e `rules-engine/convert` (conversores de texto para o "colar e converter", nota 0148): o que roda no renderer ou em `src/shared/` importa dos subcaminhos, para o compêndio não entrar no pacote da tela.
  - **Compartilhado (`src/shared/`):** tipos e schemas Zod do protocolo de rede e da API de IPC, usados por main, preload e renderer.
- **Segurança do Electron (obrigatório):** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, Content Security Policy restritiva no renderer, e todo payload de IPC e de rede validado com Zod no processo main.
- **Topologia multiplayer (sem nuvem):**
  - Todos os jogadores instalam o mesmo app. Qualquer instalação pode **hospedar** ou **entrar** em uma campanha (qualquer um pode mestrar).
  - Conexão direta entre máquinas via WebSocket puro (`ws://`, biblioteca `ws` no processo main) sobre rede virtual (Tailscale/ZeroTier) — sem TLS próprio, pois o túnel da rede virtual já criptografa e autentica o tráfego.
  - **Prazo de ações remotas:** cada `Intent` espera até 30 s pela primeira resposta; o primeiro `pending_gm` dá até 5 min para o resultado final. A expiração encerra só a espera local, sem reenviar nem cancelar no Host ([nota 0152](docs/decisions/0152-prazo-acoes-remotas.md)).
  - **Host é a autoridade** durante a sessão: guarda a campanha, resolve todas as regras, **rola todos os dados** (RNG exclusivo no Host) e transmite o estado resultante. Clientes nunca alteram estado nem rolam dados localmente — enviam intenções (`Intent`) ao Host.
  - Fluxo de uma ação: `renderer (cliente) -> IPC -> main (cliente) -> WS -> main (Host) -> rules-engine -> WS broadcast -> main -> IPC -> renderers`. O próprio mestre usa o mesmo fluxo via IPC local, sem atalhos.
  - **Consequência operacional:** a sessão roda no processo main do Host, então **o app do Host precisa ficar aberto** durante toda a sessão (pode minimizar; fechar o app encerra a mesa).
- **Versionamento desacoplado:**
  - `APP_VERSION` (SemVer), `PROTOCOL_VERSION` (inteiro) e as versões de esquema do banco (`APP_DB_SCHEMA_VERSION` e `CAMPAIGN_DB_SCHEMA_VERSION`, inteiros: o número de migrações) evoluem de forma independente.
  - **Handshake de versão** ao conectar compara `PROTOCOL_VERSION`: versões incompatíveis são recusadas com a mensagem `"Atualize o app"`.
- **Persistência local (SQLite embutido no Node, `node:sqlite`, com `PRAGMA journal_mode = WAL` e `PRAGMA foreign_keys = ON`; ver `docs/decisions/0023-sqlite-embutido-no-node.md`):**
  - Acesso ao banco só no processo main.
  - `app.db` (global na máquina): id do jogador, preferências locais e índice das campanhas hospedadas. O cache de assets não tem índice: o arquivo na pasta `assets/` é a fonte da verdade (nota 0025). O compêndio do SRD 5.2.1 fica embutido no app (JSON validado), não no banco.
  - `<campanha>.db` (portátil, um arquivo por campanha): personagens, inventários, monstros, mapas, tokens, combate, log de chat/rolagens e conteúdo homebrew daquela mesa.
  - Migrações sequenciais controladas por `PRAGMA user_version`, gerando backup automático (`.bak`) antes de alterar o schema.
  - Sem módulo nativo: o `node:sqlite` vem com o Node (o do Electron no app, o do sistema nos testes). Todo o acesso fica em `src/main/db/`, para uma troca de biblioteca, se precisar, ficar restrita a essa pasta.
- **Assets endereçados por hash do conteúdo (SHA-256 via `node:crypto`):** cacheados localmente e transferidos uma única vez sob demanda. Servidos ao PixiJS via protocolo customizado `vtt-asset://` registrado com `protocol.handle` (evitando tráfego Base64 pelo IPC), aceitando imagens (PNG, JPEG, WebP) e documentos JSON de mapas 3D (`application/json`). Modelos `.glb`, `.fbx` e `.obj` embutidos em `resources/3d-assets/`, em `<userData>/3d-assets/` e em pastas locais adicionadas pelo usuário (persistidas em `app.db`) são servidos via `vtt-3d://` (notas 0056 e 0107). A entrega dos arquivos usa streaming assíncrono, com limite de 512 MiB por arquivo (nota 0149).
- **Personagens e fichas:** o personagem pertence à campanha (`<campanha>.db` do Host) e é criado **dentro da sessão**, por `Intent` ao Host; o mestre acompanha ao vivo e pode editar as escolhas de qualquer personagem. O estado guarda só as escolhas; cada app calcula a ficha no processo main com o motor (ver `docs/decisions/0029-personagens-na-sessao.md`).
- **Cópia offline (complemento, adiada; nota 0034):** cada jogador mantém cópia local do personagem (lista de escolhas + inventário).
  - **Lista de escolhas** (construção do personagem): fora da sessão o jogador pode editar (ex.: subir de nível entre sessões); ao reconectar, o Host compara o hash e exibe o *diff* das escolhas para o mestre aprovar ou rejeitar antes de aplicar.
  - **Inventário:** durante a sessão é alterado só via `Intent` ao Host. Fora da sessão é somente leitura no cliente (o Host é a fonte da verdade e reenvia o inventário ao reconectar).
- **Distribuição e atualização automática (nota 0048):** uma tag `vX.Y.Z` faz o GitHub Actions (`release.yml`) gerar os builds (Windows, Linux AppImage e Mac) com electron-builder num **rascunho** de release; o dono confere e publica. O app (`src/main/updater/`) confere as releases ao abrir e a cada 4 horas, baixa em segundo plano e instala ao fechar, via **`electron-updater`**. Processo de release no `CONTRIBUTING.md`.
  - Integridade garantida pelo hash `sha512` dos artefatos (`latest.yml`) e pelo controle do repositório. O binário **não** usa certificado pago de code signing, então:
    - **Windows:** aviso do SmartScreen na instalação inicial é esperado.
    - **Mac:** a atualização automática exige app assinado; sem assinatura, usuários de Mac atualizam manualmente baixando a release.

## Integração das fichas (Tidy 5e Sheets)

A decisão [0118](docs/decisions/0118-adaptacao-tidy-5e-sheets.md) substitui a 0108: o fork [MOTHblank/tidy-5e-sheets](https://github.com/MOTHblank/tidy-5e-sheets) é o sistema de fichas do VTT, não apenas uma referência visual. O pacote `tidy5e-sheet` é consumido diretamente (ESM, tipos, CSS Quadrone e assets compatíveis com a CSP).

- **No fork:** componentes das fichas, layout/CSS, adaptação da API do Foundry e interações de apresentação. Não duplicar essas implementações no VTT.
- **No `projeto_rpg`:** motor de regras, dados autoritativos, permissões, persistência, protocolo, IPC e painéis específicos da mesa. `src/renderer/src/components/TidySheetHost.tsx` integra `TidyCharacterSheet` e `TidyNpcSheet`, injeta `TidyHostSlots` e usa `useRoller` para as rolagens dos personagens.
- **Contrato:** a ponte `createWindowVttBridge` e `tidy5eProjetoRpgApi.setHostBridge` conectam a ficha a `window.vtt`; `tidy-intent.ts` adapta o resultado das intenções. O Host valida as `Intent` e decide o resultado. Os tipos e schemas de `src/shared/` são a referência do contrato do VTT; mudanças incompatíveis devem ser coordenadas nos dois repositórios, sem contornar permissões ou duplicar regras na UI.
- **Ajustes manuais:** o mestre pode editar nome e efeitos de um ajuste existente na ficha desbloqueada; a edição mantém sua posição e seu estado ativo/inativo e rejeita alterações concorrentes ([nota 0212](docs/decisions/0212-edicao-ajustes-mestre.md)).
- **Referências locais:** nas fichas de magia e característica, só condições vindas dos dados tipados do Host são vinculadas. Os resumos do glossário são somente para leitura ([nota 0213](docs/decisions/0213-referencias-condicoes-ficha.md)).
- **Identidade:** fichas de personagem recebem `characterId`; fichas de monstros recebem o token selecionado. A ponte deve preservar a identidade da instância em todas as leituras, edições e atualizações; o id do compêndio não substitui o id da instância.
- **Atualização:** a dependência raiz aponta para `github:MOTHblank/tidy-5e-sheets#main`. Após integrar a mudança no fork, executar `pnpm update:tidy` no VTT, revisar a revisão resolvida no `pnpm-lock.yaml` e versionar o lockfile. Validar typecheck, lint, testes e E2E das fichas/mesa quando a integração mudar. Não assumir que todas as fichas exportadas pelo pacote já estejam habilitadas no VTT.

### Escopo adicional da integração

As fichas integradas incluem inspeção e operações sobre itens por instância, fichas limitadas, grupos, veículos, facções, bastiões e encontros. O Host mantém a autoridade sobre permissões, revisões, transferências, carga, biografia, diários, preferências sincronizadas e estoque de saque. As decisões específicas definem os limites e as funcionalidades ainda arbitradas pelo mestre:

- [0153 integracao tidy escopo](docs/decisions/0153-integracao-tidy-escopo.md)
- [0154 testes de atributo nativos](docs/decisions/0154-testes-de-atributo-nativos.md)
- [0155 inspecao itens tidy](docs/decisions/0155-inspecao-itens-tidy.md)
- [0156 fichas limitadas encontro](docs/decisions/0156-fichas-limitadas-encontro.md)
- [0157 carga inventario](docs/decisions/0157-carga-inventario.md)
- [0158 biografia personagem](docs/decisions/0158-biografia-personagem.md)
- [0159 diario personagem](docs/decisions/0159-diario-personagem.md)
- [0160 recipientes inventario](docs/decisions/0160-recipientes-inventario.md)
- [0161 grupos](docs/decisions/0161-grupos.md)
- [0162 veiculos](docs/decisions/0162-veiculos.md)
- [0163 faccoes](docs/decisions/0163-faccoes.md)
- [0164 bastioes](docs/decisions/0164-bastioes.md)
- [0165 catalogo bastioes](docs/decisions/0165-catalogo-bastioes.md)
- [0166 diario npc](docs/decisions/0166-diario-npc.md)
- [0167 faccoes privadas](docs/decisions/0167-faccoes-privadas.md)
- [0168 preferencias sincronizadas](docs/decisions/0168-preferencias-sincronizadas.md)
- [0169 carga opcional](docs/decisions/0169-carga-opcional.md)
- [0170 encontros salvos](docs/decisions/0170-encontros-salvos.md)
- [0171 preparação do Mago](docs/decisions/0171-preparacao-mago.md)
- [0172 inventário de NPC](docs/decisions/0172-inventario-npc.md)
- [0173 transferências de NPC](docs/decisions/0173-transferencias-npc.md)
- [0174 cura e acessórios de NPC](docs/decisions/0174-cura-acessorios-npc.md)
- [0175 ataques de armas de NPC](docs/decisions/0175-ataques-armas-npc.md)
- [0176 ataques à distância de NPC](docs/decisions/0176-ataques-distancia-npc.md)
- [0177 armas mágicas de NPC](docs/decisions/0177-armas-magicas-npc.md)
- [0178 armaduras de NPC](docs/decisions/0178-armaduras-npc.md)
- [0179 salvaguardas e treinamento de NPC](docs/decisions/0179-salvaguardas-treinamento-npc.md)
- [0180 conjuração e cargas de NPC](docs/decisions/0180-conjuracao-cargas-npc.md)
- [0181 pergaminhos de NPC](docs/decisions/0181-pergaminhos-npc.md)

## Estrutura do Repositório

```text
├── packages/
│   └── rules-engine/        # Pacote TS puro: schemas Zod, motor de regras, SRD e testes
│       ├── srd-source/      # PDF oficial do SRD 5.2.1 (SHA-256 e atribuição no README); fora do app
│       │   └── tools/       # Scripts de importação (Python; ferramenta de dev, ver nota 0008)
│       ├── src/
│       │   ├── schemas/     # Criaturas, itens, magias, ações, efeitos, concessões, inventário
│       │   ├── engine/      # Ficha derivada, resolução de ações, condições, RNG
│       │   └── srd/         # Compêndio do SRD 5.2.1: dados JSON transcritos (data/) e carregamento validado
│       └── tests/
│           └── fixtures/    # Personagens de referência conferidos manualmente
├── src/
│   ├── main/                # Processo main (Node)
│   │   ├── net/             # Servidor e cliente WebSocket
│   │   ├── session/         # Executor da sessão do Host (Intent -> rules-engine -> broadcast), um arquivo por área (nota 0049)
│   │   ├── table/           # Mesa deste app: hospedar ou entrar, ponte entre IPC, sessão e rede
│   │   ├── db/              # Conexões SQLite (app.db e campaign.db) e migrações
│   │   ├── assets/          # Hash SHA-256, cache local e protocolo vtt-asset://
│   │   └── updater/         # electron-updater (UpdateService)
│   ├── preload/             # contextBridge: API de IPC tipada (index.d.ts tipa window.vtt)
│   ├── renderer/            # React + PixiJS
│   │   ├── index.html       # Entrada do renderer (CSP definida aqui)
│   │   └── src/
│   │       ├── canvas/      # Palco PixiJS 2D, camadas do mapa, grid, tokens e câmera
│   │       ├── canvas3d/    # Motor e editor de mapas 3D (@pixi/3d): terreno, líquidos, props, iluminação e estúdio do mestre
│   │       ├── components/  # UI (fichas, compêndio, chat/rolagens, tracker de combate, mapas 2D/3D)
│   │       └── store/       # Estado reativo da UI
│   └── shared/              # Tipos da API de IPC (ipc.ts), schemas Zod (ipc-schemas.ts), protocolo de rede e versões
├── e2e/                     # Testes de ponta a ponta (Playwright) com o app de verdade
└── docs/
    ├── decisions/           # Registro de decisões (NNNN-titulo.md)
    ├── roadmap.md           # Histórico completo do Roadmap (fases, PRs, versões)
    ├── network-protocol.md  # Contrato fechado das mensagens WebSocket
    └── effects-spec.md      # Catálogo fechado de modificadores/efeitos suportados
```

## Especificações em `docs/`

- **`docs/network-protocol.md`:** lista fechada das mensagens JSON trocadas entre Host e clientes (ex.: `Handshake`, `Intent`, `StateSnapshot`, `StatePatch`, `AssetRequest`, `AssetChunk`), com campos e exemplos. Os schemas em `src/shared/` devem seguir exatamente esse contrato.
- **`docs/effects-spec.md`:** catálogo fechado dos tipos de efeito suportados (ex.: `flat_bonus`, `set_base_ac`, `advantage`, `disadvantage`, `resistance`, `immunity`, `grant_proficiency`, `grant_spell`, `weapon_mastery`, `condition`).
- Ambos já existem (criados no início da Fase 1) e são a referência para qualquer código de rede ou de efeitos.
- **Não inventar** mensagens ou tipos de efeito fora desses documentos. Precisou de um novo? Primeiro atualizar o documento, depois o código.

## Regras e Conteúdo (D&D 2024 / SRD 5.2.1)

- **Base:** **SRD 5.2.1** (regras de D&D 2024, licença CC-BY 4.0). O compêndio do SRD vem embutido no app, com a atribuição exigida pela CC-BY 4.0 visível na tela "Sobre" (`components/About.tsx`) e no `NOTICE`.
- **Licenças (nota 0046):** código sob **MIT** (`LICENSE`); o conteúdo do SRD (`srd/data/`, `srd-source/`) continua sob CC-BY 4.0. Textos para o público dizem "compatível com a 5ª edição / SRD 5.2.1": a licença do SRD não cobre as marcas da Wizards of the Coast.
- Rascunhos de itens homebrew são privados do mestre, validados pelo schema nativo e persistidos com revisão na campanha (nota 0187). A publicação explícita de armas mundanas e equipamentos simples acrescenta definições imutáveis ao compêndio da campanha (nota 0188); os rascunhos não publicados nunca entram no motor. O painel de itens homebrew do mestre conecta a ficha Tidy ao salvamento com revisão e à publicação (nota 0189).
- **Nunca** incluir no app ou no repositório conteúdo de livros oficiais fora do SRD. Conteúdo adicional é homebrew que o usuário cria no app (inclusive de livros que tiver); as automações dele são dados declarativos, sem scripts (nota 0084).
- **Modelagem específica de D&D 2024:**
  - Antecedentes (*Backgrounds*) concedem os aumentos de atributo (ASI) e um Talento de Origem (*Origin Feat*); Espécies não concedem ASI.
  - Armas declaram Maestrias (*Weapon Masteries*: *Cleave, Graze, Nick, Push, Sap, Slow, Topple, Vex*) como ganchos declarativos no schema.
  - Precedência de regras: fórmulas de CA não se acumulam (aplica-se a maior base + bônus planos); Vantagem e Desvantagem anulam-se mutuamente independente da quantidade; Exaustão segue os níveis 1–6 (`-2` por nível em testes d20 e `-5 ft` de deslocamento por nível).

## Princípios Centrais do Modelo de Dados e Motor

- **Tudo é dado com schema validado** (Zod): criaturas, itens, magias, ações, efeitos, classes, espécies, antecedentes, talentos.
- **Validação na borda:** todo dado persistido, recebido via IPC ou trafegado na rede passa por schemas Zod.
- **Um único motor de regras/efeitos** interpreta esses dados — usado por criaturas, itens e personagens.
- **Ações são declarativas**, ex.: ataque `+5`, dano `2d6+3` cortante, teste de CON CD `13` ou condição envenenado. O motor resolve a proposta e o mestre pode confirmar ou aplicar override.
- **Personagem = lista ordenada de escolhas de construção** (espécie, antecedente, níveis de classe, subclasse, talentos, ASIs, magias conhecidas/preparadas). Muda raramente.
- **Inventário é estado separado da lista de escolhas.** Muda com frequência (pegar itens, gastar poções, equipar/desequipar). Itens equipados/sintonizados geram efeitos que entram no cálculo da ficha.
- **Cada fonte declara o que concede por nível** (proficiências, características, resistências, magias, escolhas pendentes).
- **A ficha é sempre calculada** a partir de: escolhas + o que cada fonte concede + efeitos do inventário + ajustes do mestre. Nunca editar o resultado derivado à mão.
- **Subir de nível = adicionar uma escolha.** O sistema lista o que o nível exige e não conclui com escolhas pendentes.
- **Ajustes do mestre** (bênçãos, maldições, itens caseiros) entram como uma camada de efeitos declarativos por cima, preservando o cálculo base.
### Definições de criatura, personagens e instâncias de token

Estas são regras de modelagem e critérios para a implementação; a disponibilidade de cada operação depende dos contratos vigentes.

- **Definição de criatura:** a entrada de monstro do compêndio (identificada por `monsterId`) fornece estatísticas e ações de referência. É compartilhada como fonte, não como estado de combate mutável. Editar uma definição é uma operação de conteúdo distinta de editar uma criatura na mesa.
- **Monstro independente:** cada token (identificado por `tokenId`) criado a partir da mesma definição possui seu próprio estado de combate: PV atuais e temporários, máximo/ajustes específicos da instância quando suportados, condições, usos de recursos, recargas e demais efeitos. Alterar um deles não altera a definição nem os outros tokens. Não usar `monsterId` como chave de estado ou alvo de uma edição de instância.
- **Token vinculado a personagem:** o vínculo explícito por `characterId` representa o mesmo personagem da campanha; ficha, inventário e estado do personagem pertencem ao registro do personagem, não a uma cópia por token. Alterações nesse registro refletem em todos os tokens vinculados a ele. Posição, orientação, elevação e outros dados próprios do mapa continuam pertencendo ao token.
- **Valores derivados vs. estado mutável:** a ficha derivada é calculada pelo motor a partir das fontes e modificadores. PV atuais/temporários, gastos e condições são estado de execução autorizado pelo Host; ajustes de valores derivados devem alterar a fonte/modificador apropriado, não o resultado calculado.
- **Fluxo:** identificar explicitamente o alvo (`tokenId` para o monstro independente; `characterId` para o estado do personagem vinculado), enviar a intenção existente, validar permissões no Host, persistir e transmitir o estado correto. Se o contrato não suportar uma operação, evoluí-lo conforme as regras do projeto, sem editar estado local nem recorrer à definição compartilhada.
- **Regressão:** mudanças nesse fluxo devem testar dois tokens independentes do mesmo monstro (editar um não muda o outro nem a definição) e tokens vinculados ao mesmo personagem (estado do personagem compartilhado, dados do mapa independentes), incluindo sincronização e persistência quando aplicáveis.


## Coordenadas do canvas

Posições de tokens e medições usam unidades lógicas do grid (`1 célula = 5 ft = 100 unidades de mundo`), nunca pixels de tela.

## Testes

- Framework: **Vitest** em todo o workspace.
- O motor de regras deve ter testes unitários abrangentes em `packages/rules-engine`.
- **Personagens de referência** em `packages/rules-engine/tests/fixtures/` (ex.: `dwarf-fighter-5.json`, `elf-wizard-7.json`) com fichas conferidas manualmente ponto a ponto (CA, PV, ataques, CD de magia, perícias, resistências); testes verificam que o cálculo chega exatamente nelas.
- Toda regra, condição, maestria ou efeito novo vem com teste unitário.
- **Ponta a ponta (Playwright, `e2e/`, nota 0073):** `pnpm test:e2e` abre o app de verdade, com o mestre e um jogador em perfis temporários. Na CI, só no Linux. O mapa é conferido pela interface, sem comparar imagens.
- Testes de integração do processo main para migrações SQLite, hash SHA-256 de assets e handshake de protocolo.

## Histórico do projeto

O roadmap original está encerrado. O histórico das fases, decisões, revisões, trilhas paralelas e ideias adiadas permanece em [`docs/roadmap.md`](docs/roadmap.md). As marcações históricas não são uma fila de trabalho obrigatória. Novas tarefas seguem o pedido do usuário e os princípios do projeto.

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

# Checagem de tipos e lint em todo o workspace
pnpm typecheck && pnpm lint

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
- **Documentação modular:** manter especificações extensas em `docs/` para não inflar este arquivo.

- Perfis homebrew executáveis de cura consumível e proteção passiva usam o motor existente (nota 0190); somente campos mapeados e fórmulas limitadas são aceitos.

- Conjuração homebrew com cargas usa somente os perfis SRD permitidos e o reservatório nativo por instância (nota 0191).

- Usos ofensivos homebrew reutilizam as partes nativas de dano, ataque e salvaguarda e o fluxo de propostas do mestre (nota 0192).

- Efeitos passivos homebrew compostos usam predicados rasos de equipamento e defesas nativas (nota 0193).

- Poções homebrew com efeito temporário vinculam uma atividade ao grupo nativo de efeitos e exigem expiração por turno (nota 0194).

- Atividades compostas homebrew: cura seguida de buff em uma mudança, e até três partes de dano em ataques, dano direto e salvaguardas (nota 0195).

- Manuais homebrew de avanços fixos são consumíveis de aplicação exclusiva do mestre, com ajustes permanentes nativos e teto de atributo (nota 0196).

- Revisões de itens publicados alteram somente texto; cópias privadas têm outra identidade e permitem mudanças de regras sem migrar inventários (nota 0197).

- Armaduras mundanas homebrew usam fórmulas de CA, requisitos e treinamento nativos com categoria fixa (nota 0198).

- Ferramentas mundanas homebrew usam categorias e atributos nativos, sem bônus automáticos ou proficiência por posse (nota 0199).

- Armas, armaduras e escudos mágicos homebrew de bônus fixo usam um único item base SRD e a resolução nativa de equipamento (nota 0200); o catálogo do mestre escolhe a base SRD na criação e a ficha Tidy edita apenas o bônus mágico com revisão nativa.

- Pergaminhos homebrew têm um único círculo fixo com estatísticas da tabela SRD e magia escolhida no inventário; a leitura, permissão e consumo usam o motor nativo (nota 0201). Talentos por progressão continuam fora dos manuais de ajustes.

- Armas homebrew à distância podem usar uma referência fixa de munição SRD com alcance nativo; gasto manual como no SRD (nota 0202, conforme nota 0116).

- Poções homebrew de restauração removem condições fixas ou Exaustão pela parte nativa `restore`, sem efeitos adicionais; configuração na criação e consulta na ficha Tidy (nota 0203).

- Poções homebrew de recuperação de espaços recuperam um espaço gasto de até 3º círculo de quem usa, com a regra nativa de Pearl of Power e consumo de uma unidade (nota 0204).

- Óleos homebrew dão bônus iguais 1–3 de ataque/dano a uma arma própria não mágica elegível em combate; expiram no início do próximo turno, sem acumular aplicações do mesmo óleo (nota 0205).

- Consumíveis homebrew de invocação fixa usam uma besta SRD de ND 0–1/4, uma ativa por fonte e invocador; o painel de atividades Tidy usa o formulário de posicionamento nativo (nota 0206). Duração acompanhada pelo mestre.

- Equipamentos mágicos homebrew de bônus fixo compartilham o mesmo validador entre publicação e derivação NPC; treinamento e seleção de armadura continuam explícitos e a munição de ataques NPC segue o consumo nativo (nota 0207).

- NPCs independentes podem usar em si a poção homebrew de restauração por `npc.inventory/use.restore`, com revisão, propriedade e capacidade de agir; mesma resolução de condições de personagens (nota 0208).

- Iniciativa e imunidades a condições de acessórios homebrew NPC têm aprovação GM separada (`passive.approve`), com o mesmo validador de publicação e derivação nativa; não ampliam aprovações antigas (nota 0209).

### Preparação diária de magias

A preparação de Druida é uma seleção revisionada e validada pelo Host, separada do grimório do Mago. A lista do Druida usa o nível da própria classe, não os espaços combinados de multiclasse; magias sempre preparadas do Druida e do Círculo da Terra ficam fora do limite. A ficha edita um rascunho, e só depois de salvar a seleção o motor libera as magias. Ver decisão 0211.

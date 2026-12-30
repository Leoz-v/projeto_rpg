# Sistema de RPG (VTT Próprio)

Virtual tabletop (VTT) desktop para jogar campanhas de D&D entre amigos. Projeto pessoal: o objetivo é um sistema **sólido, previsível e totalmente sob nosso controle**, sem depender do ecossistema de módulos do Foundry. A ficha usa o port do Tidy 5e Sheets integrado diretamente ao renderer (nota 0215).

## Evolução do Projeto

Este documento é **vivo**: a direção do projeto pode mudar e novas funcionalidades serão adicionadas. Ele descreve o estado atual das decisões, não um contrato imutável.

- **Instruções do usuário têm prioridade.** Se um pedido contradiz este arquivo, apontar o conflito, confirmar com o usuário e então seguir o pedido. Nunca recusar nem contornar a regra silenciosamente.
- **Mudou uma decisão, atualiza este arquivo na mesma tarefa.** Mudança de arquitetura, stack ou convenção → atualiza a seção correspondente, junto com o código. O roadmap original está encerrado; seu histórico permanece em `docs/roadmap.md`, sem duplicação neste arquivo. Este arquivo nunca deve descrever algo que o código não faz mais.
- **Registro de decisões em `docs/decisions/`:** toda mudança relevante gera uma nota curta `NNNN-titulo.md` (ex.: `0003-trocar-pixijs.md`) com: contexto, decisão, alternativas descartadas e consequências. Notas antigas não são apagadas; uma decisão revertida ganha nova nota que a substitui. Usar identificadores únicos e conferir duplicidades conforme `CONTRIBUTING.md`.
- **Princípios vs. escolhas atuais:**
  - **Princípios** (marcados com 🔒 neste arquivo): a essência do projeto. Mudá-los é possível, mas exige discussão explícita com o usuário, nota em `docs/decisions/` e revisão do impacto no resto do sistema.
  - **Escolhas atuais** (todo o resto: bibliotecas, ordem das fases, estrutura de pastas, catálogo de efeitos, formato das mensagens): podem ser trocadas livremente quando o usuário pedir, seguindo as regras acima.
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

## Stack e Decisões de Arquitetura

- **App desktop com Electron** (versão estável mais recente), tudo em **TypeScript estrito**. Build com **electron-vite**, empacotamento com **electron-builder**.
  - Motivo da escolha (vs. Tauri): uma só linguagem de ponta a ponta, motor de regras rodando no mesmo processo do servidor do Host e Chromium embutido (renderização WebGL idêntica em Windows e Linux; o Mac deixou de ser suportado, nota 0233). Ver `docs/decisions/0001-electron-em-vez-de-tauri.md`.
- **UI:** React + TypeScript. **Canvas do mapa:** PixiJS v8 (2D em `canvas/` e 3D com `@pixi/3d` em `canvas3d/`), desacoplado da árvore de componentes React.
- **Monorepo com pnpm workspaces** (`pnpm-workspace.yaml` na raiz). Usar `node-linker=hoisted` no `.npmrc` (exigido pelo electron-builder com pnpm).
- **Divisão de responsabilidades por processo:**
  - **Processo main (`src/main/`, Node):** infraestrutura e orquestração — servidor/cliente WebSocket, acesso ao SQLite, cache de assets por SHA-256, protocolo customizado `vtt-asset://`, auto-updater e o **executor da sessão do Host** (recebe `Intent`, chama o motor de regras, persiste e transmite o resultado). **Não implementa regras de D&D**, só chama o motor.
  - **Preload (`src/preload/`):** ponte mínima e tipada entre main e renderer via `contextBridge`. Nada além de expor a API de IPC.
  - **Renderer (`src/renderer/`):** interface reativa (`pt-BR`), renderização do mapa PixiJS e despacho de intenções. Sem acesso a Node.
  - **Motor de regras (`packages/rules-engine/`, nome do pacote: `rules-engine`):** TypeScript puro, sem dependência de UI, Electron ou APIs do Node. Contém schemas Zod, cálculo de ficha derivada, resolução de ações/efeitos e gerador de RNG auditável/injetável. Exporta `rules-engine` (tudo, incluindo o compêndio) e 29 subcaminhos sem o compêndio (`schemas`, `math`, `space`, `areas`, `hit-points`, `rest`, `counterspell`, `spell-slots`, `spells`, `resources`, `monster-uses`, `item-use`, `item-activity-costs`, `npc-activity-costs`, `multiattack`, `vision`, `inspiration`, `damage-reactions`, `metamagic`, `forms`, `encounters`, `travel`, `coins`, `containers`, `conditions`, `feature-uses`, `bastions`, `random-tables` e `convert` — nota 0148): o que roda no renderer ou em `src/shared/` importa dos subcaminhos, para o compêndio não entrar no pacote da tela (conferido por `src/main/renderer-bundle.test.ts`, nota 0266).
  - **Compartilhado (`src/shared/`):** tipos e schemas Zod do protocolo de rede e da API de IPC, usados por main, preload e renderer.
- **Dados 3D:** controles e motor local em src/renderer/src/dice/, TypeScript estrito e Vite. Three.js e cannon-es (MIT) somente para a bandeja, prévia e física local de dados; a simulação roda em Web Worker dedicado do renderer, sem Node e sem IPC adicional; mapas continuam em PixiJS. A implementação independente recebe as faces já resolvidas e filtradas pelo Host, sem RNG de regras no renderer, sem alterar resultados e sem módulos Foundry. A migração e o estado de paridade estão no README.md dessa pasta. A biblioteca de visuais pessoais usa armazenamento local por jogador, com vínculos de dados personalizados por campanha; estilos explícitos do Host têm prioridade. Ver notas 0258–0263. A opção pessoal em Opções > VTT > Desempenho desliga a representação 3D na mesa, sem afetar as rolagens do Host nem os demais jogadores (nota 0313).
- **Segurança do Electron (obrigatório):** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, Content Security Policy restritiva no renderer, e todo payload de IPC e de rede validado com Zod no processo main.
- **Topologia multiplayer (sem nuvem):**
  - Todos os jogadores instalam o mesmo app. Qualquer instalação pode **hospedar** ou **entrar** em uma campanha (qualquer um pode mestrar).
  - Conexão direta entre máquinas via WebSocket puro (`ws://`, biblioteca `ws` no processo main) sobre rede virtual (Tailscale/ZeroTier) — sem TLS próprio, pois o túnel da rede virtual já criptografa e autentica o tráfego.
  - Cada identidade remota prova posse de uma chave Ed25519 num desafio único do Host. A chave privada fica no `app.db` do jogador; só a chave pública vinculada ao id fica no banco da campanha, fora do estado da sessão. O mestre pode autorizar a chave pública de um jogador antigo no lobby, com a campanha fechada e confirmação por canal independente (notas 0228 e 0254).
  - O mestre escolhe o máximo de jogadores conectados ao hospedar: 8 por padrão, até 20 (nota 0273).
  - Envios de imagens de jogadores têm limites por conexão e por Host, controle de taxa e prazo fixo (nota 0223).
  - **Prazo de ações remotas:** cada `Intent` espera até 30 s pela resposta do Host. A expiração encerra só a espera local, sem reenviar nem cancelar no Host ([nota 0152](docs/decisions/0152-prazo-acoes-remotas.md), atualizado pela [nota 0379](docs/decisions/0379-limpeza-protocolo-e-midia.md)).
  - Gabaritos de magia duradouros têm duração própria em tempo de jogo e término por concentração, com remoção manual preservada (nota 0242). Cada nova conjuração de Concentração recebe o UUID do `spell_cast` como `castingId`; reconjurar a mesma magia encerra a instância anterior e seus vínculos. A identificação do catálogo continua separada (nota 0250).
  - O diário de personagem é sincronizado por entrada, com índices recalculados sobre a lista autorizada de cada jogador; o Host preserva as revisões por entrada e a privacidade (nota 0251).
  - **Host é a autoridade** durante a sessão: guarda a campanha, resolve todas as regras, **rola todos os dados** (RNG exclusivo no Host) e transmite o estado resultante. Clientes nunca alteram estado nem rolam dados localmente — enviam intenções (`Intent`) ao Host.
  - Fluxo de uma ação: `renderer (cliente) -> IPC -> main (cliente) -> WS -> main (Host) -> rules-engine -> WS broadcast -> main -> IPC -> renderers`. O próprio mestre usa o mesmo fluxo via IPC local, sem atalhos.
  - **Consequência operacional:** a sessão roda no processo main do Host, então **o app do Host precisa ficar aberto** durante toda a sessão (pode minimizar; fechar o app encerra a mesa).
  - A abertura e o encerramento da mesa reservam o controlador antes de qualquer espera assíncrona. Outro pedido não abre banco nem socket até a limpeza terminar (nota 0229).
- **Versionamento desacoplado:**
  - `APP_VERSION` (SemVer), `PROTOCOL_VERSION` (inteiro) e as versões de esquema do banco (`APP_DB_SCHEMA_VERSION`, `CAMPAIGN_DB_SCHEMA_VERSION` e `STUDIO_DB_SCHEMA_VERSION`, inteiros: o número de migrações) evoluem de forma independente.
  - **Handshake de versão** ao conectar compara `PROTOCOL_VERSION`: versões incompatíveis são recusadas com a mensagem `"Atualize o app"`.
  - Snapshots e patches grandes são divididos sem aumentar o limite de 1 MiB por frame. O cliente aplica o estado completo de uma vez, com limites de memória e prazo (nota 0227).
- **Persistência local (SQLite embutido no Node, `node:sqlite`, com `PRAGMA journal_mode = WAL` e `PRAGMA foreign_keys = ON`; ver `docs/decisions/0023-sqlite-embutido-no-node.md`):**
  - Acesso ao banco só no processo main.
  - `app.db` (global na máquina): id do jogador, preferências locais e índice das campanhas hospedadas. O cache de assets não tem índice: o arquivo na pasta `assets/` é a fonte da verdade (nota 0025). O compêndio do SRD 5.2.1 fica embutido no app (JSON validado), não no banco.
  - `<campanha>.db` (portátil, um arquivo por campanha): personagens, inventários, monstros, mapas, tokens, combate, log de chat/rolagens e conteúdo homebrew daquela mesa.
  - Revisões do Host gravam só os dados afetados, numa transação. Uma falha força a próxima tentativa a sincronizar o estado inteiro (nota 0224).
  - O lobby importa o JSON de recuperação v1 como campanha independente. A prévia avisa sobre assets ausentes e vínculos a refazer (notas 0255 e 0270).
  - Migrações sequenciais controladas por `PRAGMA user_version`, gerando backup automático (`.bak`) antes de alterar o schema.
  - Sem módulo nativo: o `node:sqlite` vem com o Node (o do Electron no app, o do sistema nos testes). Todo o acesso fica em `src/main/db/`, para uma troca de biblioteca, se precisar, ficar restrita a essa pasta.
- **Assets endereçados por hash do conteúdo (SHA-256 via `node:crypto`):** cacheados localmente e transferidos uma única vez sob demanda. Servidos ao PixiJS via protocolo customizado `vtt-asset://` registrado com `protocol.handle` (evitando tráfego Base64 pelo IPC), aceitando imagens (PNG, JPEG, WebP, SVG estático validado; nota 0298), vídeos (WebM, MP4; envio por jogadores na nota 0379), sons (MP3, OGG, WAV, FLAC; nota 0290) e documentos JSON de mapas 3D (`application/json`). Modelos `.glb`, `.fbx` e `.obj` embutidos em `resources/3d-assets/`, em `<userData>/3d-assets/` e em pastas locais adicionadas pelo usuário (persistidas em `app.db`) são servidos via `vtt-3d://` (notas 0056 e 0107). A entrega dos arquivos usa streaming assíncrono, com limite de 512 MiB por arquivo (nota 0149).
  - Downloads WebSocket leem e enviam um pedaço por vez, com fila e taxa por jogador; aguardam o socket drenar antes de continuar (nota 0246). O prazo conta só a transferência, não a fila; o WebSocket comprime as mensagens, e o palco 2D tenta de novo uma imagem que falhou (nota 0268).
- **Ajuste fino de fontes de luz:** o mestre oculta os ícones localmente e seleciona emissores para ajustar a posição em 2D/3D. Os offsets persistem na campanha, sem mover tokens ou o documento 3D; o Host recalcula a visão (nota 0308).
- **Geometria de cenas 3D no Host:** terreno (altura, aberturas e interior) e luzes embutidas são extraídos uma vez por SHA-256 e compartilhados entre movimento, névoa e visibilidade durante a sessão. Paredes e portas editáveis permanecem no estado do mapa; a extração de paredes embutidas na criação/atualização usa os metadados atuais do catálogo 3D ([nota 0245](docs/decisions/0245-cache-geometria-cenas.md)).
- **Cache de fichas e visão no Host:** a ficha é guardada por registro de personagem e compêndio; o contexto de visão de um mapa vale enquanto mapa, tokens, personagens, conteúdo e cena forem os mesmos objetos. O estado da sessão nunca é alterado no lugar ([nota 0265](docs/decisions/0265-cache-de-fichas-e-visao.md)).
- **Diagnóstico de erros:** o main grava os erros dele e da tela em `<userData>/errors.log`, só neste computador, sem usuário do sistema, endereços de rede nem chaves. "Copiar diagnóstico" (tela "Sobre" e tela de falha) põe o fim do registro na área de transferência. Um erro inesperado numa ação entra no registro do Host ([nota 0272](docs/decisions/0272-diagnostico-de-erros.md)).
- **Estado na tela:** o main manda à tela só o que mudou desde o último estado enviado, numerado; a tela aplica sem trocar os objetos que não mudaram e pede a mesa inteira se perder uma mudança (`src/shared/table-sync/`). Um efeito que consulta o main declara todas as partes do estado de que depende ([nota 0267](docs/decisions/0267-mudancas-para-a-tela.md)).
- **Teleporte de magias:** resolução declarativa em `Spell.resolution`, com alcance calculado pelo motor. O Host valida o destino e usa a geometria de apoio dos modelos salva na cena. A prévia e os efeitos visuais são locais, derivados do estado autorizado e filtrado. Limitações, formato e comportamento em 2D/3D: [docs/teleportation.md](docs/teleportation.md).
- **Áreas de magia por turno:** o Host guarda os dados mecânicos da conjuração no gabarito duradouro; limpar o chat não encerra a automação. Os dados internos ficam no Host (nota 0241). A campanha preserva áreas duradouras de conjurações, inclusive seu tempo restante (nota 0252).
- **Modelos de encontro:** o mestre guarda composições do compêndio, posições relativas, equipamento, quantidades e tabelas de saque por variante. O Host instancia novos tokens e um registro de encontro independente, sem iniciar combate nem alterar o modelo (nota 0244).
- **Tabelas aleatórias:** o mestre cria, cola ou importa tabelas de encontros, tesouros e texto na campanha; só ele as recebe, e o Host rola tudo e escreve o resultado no chat. As tabelas prontas usam só o SRD ([nota 0324](docs/decisions/0324-tabelas-aleatorias.md)). As criaturas sorteadas viram, depois da revisão do mestre, tokens e um encontro salvo ([nota 0326](docs/decisions/0326-encontros-das-tabelas.md)). Sem tabela, o Host sorteia o grupo pelo orçamento de XP; os ambientes das criaturas são sugestão nossa, em `rules-engine/src/content/`, e o mestre os muda por campanha ([nota 0327](docs/decisions/0327-sorteio-de-encontros.md)). Itens e moedas sorteados, por tabela ou pelo nível do grupo, vão para o saque ou para um personagem depois da revisão do mestre; as quantias são nossas ([nota 0328](docs/decisions/0328-tesouros.md)).
- **Sinais no mapa:** fora de combate, o Host valida o ponto e envia o evento temporário apenas a quem enxerga a célula. As câmeras permanecem independentes (nota 0256).
- **Efeitos de ataques e magias no mapa:** cada tela desenha golpes, projéteis, áreas os números de dano e cura e os sons a partir das entradas novas do chat que já recebeu filtradas, depois dos dados 3D; sem mudar o protocolo nem reconhecer magias pelo nome. Quem não vê o atacante só vê o efeito no alvo. Vale nos mapas 2D e 3D ([nota 0277](docs/decisions/0277-efeitos-de-ataques-no-mapa.md)). No mapa 3D, os efeitos usam malhas nativas `@pixi/3d` com oclusão de profundidade, recorte pela máscara de visão e camadas de solo/altura real; os números seguem na `hudLayer` ([nota 0380](docs/decisions/0380-efeitos-nativos-em-3d.md)). Uma magia pode declarar outra aparência em `Spell.animation`, só visual ([nota 0278](docs/decisions/0278-animacao-das-magias.md)). O estúdio de efeitos, no Homebrew do mestre, cria efeitos descritos como dados (`src/shared/map-effect.ts`) com o mesmo desenho da mesa ([nota 0289](docs/decisions/0289-estudio-de-efeitos.md)) e oferece prévia em 2D e 3D ([nota 0380](docs/decisions/0380-efeitos-nativos-em-3d.md)). O mestre os salva na campanha, liga a magias e armas sem alterar o SRD e importa sons curtos; o Host anota o efeito na entrada do chat e envia aos jogadores só a aparência em uso ([nota 0290](docs/decisions/0290-efeitos-da-campanha.md)). O modo avançado soma camadas próprias numa linha do tempo ([nota 0291](docs/decisions/0291-camadas-dos-efeitos.md)).
- **Alvos de combate:** o Host valida os IDs indicados em ataques, salvaguardas forçadas e partes de magia pela detecção atual e pelo mapa da origem. O mestre adjudica efeitos sobre criaturas não detectadas (nota 0226). O alvo marcado no mapa é o alvo inicial dos ataques, magias e salvaguardas, pela regra única de `components/marked-targets.ts` ([nota 0310](docs/decisions/0310-alvo-marcado-nos-formularios.md)). A fila de combate enviada aos jogadores acompanha a mesma detecção em snapshots e patches (nota 0230).
- **Elevação de tokens:** o Host distingue voo, escalada e reposicionamento do mestre. O deslocamento efetivo e a altura da parede vêm do estado da mesa, não do cliente (nota 0225).
- **Personagens e fichas:** o personagem pertence à campanha (`<campanha>.db` do Host) e é criado **dentro da sessão**, por `Intent` ao Host; o mestre acompanha ao vivo e pode editar as escolhas de qualquer personagem. O estado guarda só as escolhas; cada app calcula a ficha no processo main com o motor (ver `docs/decisions/0029-personagens-na-sessao.md`).
- **Cópia offline (complemento, adiada; nota 0034):** cada jogador mantém cópia local do personagem (lista de escolhas + inventário).
  - **Lista de escolhas** (construção do personagem): fora da sessão o jogador pode editar (ex.: subir de nível entre sessões); ao reconectar, o Host compara o hash e exibe o *diff* das escolhas para o mestre aprovar ou rejeitar antes de aplicar.
  - **Inventário:** durante a sessão é alterado só via `Intent` ao Host. Fora da sessão é somente leitura no cliente (o Host é a fonte da verdade e reenvia o inventário ao reconectar).
- **Distribuição e atualização automática (nota 0048):** uma tag `vX.Y.Z` faz o GitHub Actions (`release.yml`) gerar os builds (Windows e Linux AppImage; sem Mac, nota 0233) com electron-builder num **rascunho** de release; o dono confere e publica. O app (`src/main/updater/`) confere as releases ao abrir e a cada 4 horas, baixa em segundo plano e instala ao fechar, via **`electron-updater`**. Processo de release no `CONTRIBUTING.md`.
  - Integridade garantida pelo hash `sha512` dos artefatos (`latest.yml`) e pelo controle do repositório. O binário **não** usa certificado pago de code signing, então:
    - **Windows:** aviso do SmartScreen na instalação inicial é esperado.

## Interface da mesa

A capa do lobby usa componentes locais do React Bits em `src/renderer/src/components/react-bits/`. O registro em `components.json` usa as variantes TypeScript com CSS. O brilho e as brasas respeitam a preferência de movimento reduzido (nota 0382).

- **Fichas de item (Quadrone):** edição de definições nativas e apresentação de cópias distinguem dados de regras, recursos de inventário e aparência. Detalhes e cabeçalho dão acesso aos controles da instância; prosa compartilhada segura e efeitos legíveis são reutilizados nas fichas de atores. A identificação é do mestre; a aparência de uma cópia identificada pode ser editada pelo dono autorizado do personagem, com validação do Host e de acesso à imagem (nota 0362). O contrato Studio mantém alvos anteriores ao atualizar a árvore de schemas (nota 0363). A edição de rascunhos usa um único editor com campos físicos diretos, o chat formata itens como cartões de regras e o inventário agrupa pela classificação visível, preservando o inspetor da instância quando muda de seção (nota 0364). O editor localiza campos, opções e erros de validação em pt-BR, inclusive alvos parametrizados; nomes e conteúdo importado permanecem no idioma de origem e os códigos do motor não mudam (nota 0365). O Estúdio 3D usa rótulos pt-BR para materiais, formas, líquidos, modelos distribuídos e mensagens; a busca mantém os nomes originais e aceita termos em português sem acentos. Chaves e valores internos não são traduzidos (nota 0366). As fichas de magia usam cabeçalho comum com emblema da escola, círculo base/efetivo, listas do catálogo e retrato editável em rascunhos autorizados; a origem do conjurador continua separada. Referências vivas preservam a origem exata, mostram publicação e recursos reais, e o preparo reutiliza o painel revisionado do Host. As abas Detalhes e Atividades usam o layout compacto Quadrone, componentes e suprimentos nativos em linha, e tabela de partes da resolução com configuração adicional (nota 0368). A conjuração tem seletores nativos de quantidade/unidade, condição textual e duração limitada; o modo texto personalizado preserva os valores de origem e o motor lê as grafias inglesas nativas, incluindo unidades abreviadas do Studio; a validação de reação usa alcance exato em pés e a edição explícita sincroniza durações reconhecidas com concentração, e Metamagia/áreas compartilham a interpretação estrita de segundos inteiros; editor, filtros de magias, ações e tooltips compartilham a projeção textual de tempo de conjuração. Referências de magias distinguem organização local da definição: o mestre abre o editor de uma entrada publicada ou de origem SRD/Studio, gravando revisão local com o mesmo id; clonar cria um rascunho separado (notas 0369 e 0370). As atividades das referências vivas de magia abrem a conjuração completa pelo fluxo existente do personagem/NPC; usos, tempo e fórmulas usam colunas responsivas e projeções sem novos custos ou regras (nota 0371). A seção Alvos edita a quantidade nativa de cada parte e o acréscimo por círculo; Área de efeito expõe formas, dimensões em pés, origem e múltiplos gabaritos suportados, sem criar outro modelo de alvo (nota 0372). O limite de 20 alvos/aplicações é validado em todos os círculos e patamares; áreas múltiplas da mesma parte podem ser posicionadas separadamente, com seleção unificada, duração compartilhada e resolução sem duplicação. O cilindro continua usando a projeção horizontal; altura é descritiva (nota 0373). A aba Efeitos das magias edita as declarações das próprias partes de resolução (condições, bônus, escolhas, escalas e gatilhos), sem documentos de efeito independentes. Fichas de referência PC/NPC/Compêndio mostram as mesmas declarações com origem, duração e resumo; não há aplicação, transferência ou supressão fictícias (nota 0374). As referências de magias de atores mostram atributo, CD, ataque, método e reservas reais com recuperação. Conjurar de uma linha de classe ou concessão mantém as rotas e atributos daquela origem; escolher sem origem usa a preferência revisionada existente. As reservas continuam compartilhadas segundo o motor e o Host (nota 0375). Referências NPC e Compêndio compartilham cartões de magia pelo chat nativo, sem conjuração; cartões da biblioteca mostram escola/ritual/concentração e o primeiro editor preserva a imagem da entrada original (nota 0376). O menu do cabeçalho centraliza as ações de definição de magias sem ocupar a coluna lateral; a fonte distribuída atende ambos os temas, e referências PC/NPC exibem a descrição alternativa de chat em seção própria (nota 0377). A gramática de conjuração também projeta valores conhecidos em pt-BR nos campos de leitura, atividades, efeitos e biblioteca, preservando as strings canônicas e condições; o editor identifica quantidade/unidade e conserva os decimais de origem (nota 0378).
- **Mescla do solo base 3D:** alcance, intensidade, variação de cores e escala das manchas são aparência do mapa, independentes por camada e gravados opcionalmente no snapshot. O padrão reproduz a janela RS2 10 × 10; a tabela de somas prefixadas mantém a consulta O(1), e a invalidação dos chunks respeita a janela escolhida. Presets e desfazer/refazer não alteram os materiais, revestimentos ou colisão (nota 0367).

- **Ficha de encontro (Quadrone):** classe de dificuldade e orçamento do grupo de referência, estatísticas publicadas e editor visual da composição/variantes/posições no modo edição. O Host continua responsável pela colocação, sorteio e saque; o resumo de tokens existentes não muda identidades nem recursos ([nota 0330](docs/decisions/0330-ficha-encontro-composicao.md)). Pré-rolagem de quantidades por fórmula e retrato independente com asset verificado ([nota 0331](docs/decisions/0331-encontro-quantidades-retrato.md)). Aba de combate própria, preparação com pré-rolagem, inclusão, visibilidade e eventos sem token ([nota 0332](docs/decisions/0332-ficha-encontro-combate.md)). Planos persistentes por variante com iniciativa anterior à colocação e remapeamento dos membros ([nota 0333](docs/decisions/0333-planos-de-combate.md)). Ações dos membros, referências e PV individuais preparados antes de colocar tokens ([nota 0334](docs/decisions/0334-pv-membros-encontro.md)). Inventário do tesouro com metadados de estoque, ações por entrada, moedas e apresentação configurável ([nota 0335](docs/decisions/0335-tesouro-ficha-encontro.md)). Resumo e descrição privados independentes, edição/cópia na aba própria e distribuição de saque pelo cabeçalho; XP permanece orçamento de encontro, não saldo de progressão ([nota 0336](docs/decisions/0336-resumo-descricao-encontro.md)). Tabela de membros com seções e colunas responsivas, pins locais e estatísticas efetivas autorizadas do NPC ([nota 0337](docs/decisions/0337-preferencias-membros-encontro.md)). Arraste de criaturas do Compêndio adiciona à composição salva ou ao rascunho, sem criar tokens ([nota 0338](docs/decisions/0338-arraste-criaturas-encontro.md)). Layout de combate compartilhado entre plano e combate ativo com preferências locais e ordem autoritativa preservada ([nota 0339](docs/decisions/0339-layout-combate-encontro.md)). Marcadores vinculados reservam posições da variante e são substituídos atomicamente pelos tokens reais sem duplicar iniciativas ([nota 0340](docs/decisions/0340-marcadores-vinculados-encontro.md)); comparação e diferenças restantes em [auditoria de paridade](docs/encounter-sheet-parity.md).

A entrada separa mestre e jogador. A mesa combina mapa central, ferramentas por papel e atividade independente. O React mantém os rascunhos e o perfil local guarda a largura dos painéis ([decisão 0216](docs/decisions/0216-interface-da-mesa.md)). A ordem dos turnos ocupa uma faixa sob o mapa, independente do chat ([decisão 0217](docs/decisions/0217-combate-independente-do-chat.md)). No chat, o React formata o texto compartilhado e distingue os autores e os resultados resolvidos pelo Host ([decisão 0218](docs/decisions/0218-apresentacao-do-chat.md)). Consulte o [guia de navegação e estilos](design/DESIGN.md).

As confirmações usam `confirmAction` ou `confirmThen` (`store/confirm.ts`), com o visual do app, nunca `window.confirm` ([decisão 0270](docs/decisions/0270-confirmacoes-do-app.md)).

As esperas usam `LoadingNotice`, que surge depois de 0,3 s sem bloquear a mesa e mostra a porcentagem dos arquivos vindos do Host (`store/loading.ts`). Entrar numa mesa pode ser cancelado ([decisão 0271](docs/decisions/0271-avisos-de-carregamento.md)).

A abertura mostra uma barra por etapas reais (`src/renderer/src/startup/`). A mesa carrega depois da tela inicial: `App`, `Lobby` e o que eles usam não importam a mesa por valor. Todo `.css` entra em `src/renderer/src/styles/index.ts`, na ordem da cascata ([decisão 0318](docs/decisions/0318-abertura-em-etapas.md)).

O tutorial guiado aparece na primeira visita à tela inicial, à mesa do mestre e à do jogador, e volta pelo botão "?", inteiro ou por tópico. O conteúdo são dados em `src/renderer/src/tutorial/topics.ts`: mudou um painel ou o uso dele, atualize o tópico ([decisão 0312](docs/decisions/0312-tutorial-guiado.md)). Os guias avançados, em `guides.ts`, explicam uma ferramenta por vez e só abrem pela ajuda: mudou a ferramenta, atualize o guia ([decisão 0329](docs/decisions/0329-guias-avancados.md)).

Em Cenas da campanha, o mestre pode pré-visualizar e transferir o grupo para uma cena 2D fora de combate (nota 0257).

Em Encontros, o mestre pode instanciar os tokens ocultos e revelar o grupo pelo encontro salvo (nota 0253).

As ferramentas de cada papel ficam no cabeçalho. Recolher o painel libera toda a margem esquerda ([decisão 0219](docs/decisions/0219-ferramentas-no-cabecalho.md)). Opções centraliza as preferências e Sobre; Sessão mantém participantes, conexão e operações da campanha (nota 0309). A preferência pessoal de unidades de medida (`ft`/`m`, `lb`/`kg`, `mi`/`km`) fica em **Opções → Unidades de medida** (`store/measurements.ts`) e usa conversões arredondadas apenas na exibição, sem alterar regras nem estado compartilhado ([nota 0383](docs/decisions/0383-unidades-de-medida.md)). As regras homebrew opcionais da campanha (crítico, Exaustão ao cair a 0 PV, componentes materiais, poções de cura e flanqueamento) ficam em **Opções → Campanha → Regras homebrew**, persistidas na campanha (`homebrewRules`), visíveis a todos os jogadores e editadas apenas pelo mestre via Host (`homebrew_rules.configure`), com toda a resolução no motor de regras ([nota 0384](docs/decisions/0384-regras-homebrew.md)). A janela abre maximizada por padrão e o menu nativo fica oculto; Tela e janela permite escolher a inicialização, escala da interface, restaurar a posição e o menu e alternar tela cheia, também pelo botão no cabeçalho e F11 (nota 0311).

O Compêndio reúne consulta ao SRD e ao conteúdo publicado da campanha. O mestre mantém os rascunhos e a publicação na seção Homebrew ([decisão 0221](docs/decisions/0221-compendio-da-mesa.md)). O catálogo `content` guarda rascunhos e publicados de todos os tipos do compêndio, com travas gerais de tamanho e de dados ([decisão 0232](docs/decisions/0232-catalogo-de-conteudo.md)). A ferramenta de criação valida cada definição pelo schema do motor. Espécies, antecedentes, talentos, classes, subclasses, magias e o editor de regras de itens usam abas e tabelas editáveis da ficha Quadrone, com configuração semântica recursiva, seleção de variantes e tabelas de declarações aninhadas ([decisão 0342](docs/decisions/0342-configuracao-declaracoes-quadrone.md)); os demais tipos conservam o formulário gerado (`components/content/`, [decisão 0341](docs/decisions/0341-edicao-nativa-definicoes.md), [decisão 0234](docs/decisions/0234-editor-de-especies.md)). A consulta apresenta fatos por subtipo, arte e resumos declarativos sem inventar valores de instância ([decisão 0343](docs/decisions/0343-apresentacao-fichas-itens.md)). Instalações, modelos de bastião e o renome de membros de facções abrem fichas Quadrone com seus contratos nativos revisionados, sem novos itens ou modificadores ([decisão 0344](docs/decisions/0344-fichas-instalacoes-renome.md)). A arte própria das definições nativas usa um hash de imagem validado pelo Host, fora das regras, com a mesma revisão da definição e distribuição após publicação ([decisão 0345](docs/decisions/0345-arte-definicoes-conteudo.md)). Itens no inventário podem ter aparência não identificada por instância, com edição/revelação exclusiva do mestre e preservação das regras ([decisões 0347](docs/decisions/0347-identificacao-itens.md) e [0348](docs/decisions/0348-identificacao-estoques.md), incluindo recipientes, NPCs, grupos, veículos e encontros). Atividades nomeadas de itens comuns e mágicos selecionam usos nativos com ativação e custo próprios, resolvidos pelo Host ([decisões 0349](docs/decisions/0349-atividades-itens.md) e [0350](docs/decisions/0350-consumo-recursos-atividades.md), com materiais e reservas do personagem). O homebrew sai e entra em arquivo JSON, sempre como rascunho ([decisão 0247](docs/decisions/0247-exportar-e-importar-homebrew.md)).

## Integração das fichas (Tidy 5e Sheets)

O código, CSS e assets da ficha Quadrone ficam em `src/renderer/src/tidy/`. O VTT compila e testa a ficha junto com o renderer, sem pacote, bundle separado ou pin do fork ([decisão 0215](docs/decisions/0215-tidy-no-renderer.md)).

- `src/renderer/src/components/TidySheetHost.tsx` integra as fichas. O Host valida as `Intent` e controla regras, permissões e persistência; os contratos ficam em `src/shared/`.
- Testes de ferramenta são derivados no motor e rolados pelo Host pelo mesmo fluxo de `roll.d20`; a perícia relevante é contextual (nota 0236).
- Fichas de personagem usam `characterId`; fichas de monstros usam a identidade do token selecionado, não o ID do compêndio.
- Os fluxos de ficha, inventário e NPCs, o catálogo homebrew do mestre e a preparação diária do Druida estão documentados nas [decisões do projeto](docs/decisions/) (0153–0215).

## Estrutura do Repositório

```text
├── packages/
│   └── rules-engine/        # Pacote TS puro: schemas Zod, motor de regras, SRD e testes
│       ├── srd-source/      # PDF oficial do SRD 5.2.1 (SHA-256 e atribuição no README); fora do app
│       │   └── tools/       # Scripts de importação (Python; ferramenta de dev, ver nota 0008)
│       ├── src/
│       │   ├── schemas/     # Criaturas, itens, magias, ações, efeitos, concessões, inventário
│       │   ├── engine/      # Ficha derivada, resolução de ações, condições, RNG
│       │   ├── convert/     # Conversores de texto SRD 5.2.1 (monstros, magias, tabelas; nota 0148)
│       │   ├── content/     # Dados escritos por nós que complementam o SRD (ambientes das criaturas)
│       │   └── srd/         # Compêndio do SRD 5.2.1: dados JSON transcritos (data/) e carregamento validado
│       └── tests/
│           └── fixtures/    # Personagens de referência conferidos manualmente
├── src/
│   ├── main/                # Processo main (Node)
│   │   ├── net/             # Servidor e cliente WebSocket
│   │   ├── session/         # Executor da sessão do Host (Intent -> rules-engine -> broadcast), um arquivo por área (nota 0049)
│   │   ├── table/           # Mesa deste app: hospedar ou entrar, ponte entre IPC, sessão e rede
│   │   ├── db/              # Conexões SQLite (app.db, campaign.db e studio-compendium.db) e migrações
│   │   ├── assets/          # Hash SHA-256, cache local e protocolos vtt-asset:// e vtt-3d://
│   │   ├── compendium-studio/ # Leitura, validação, compilação e revisão de pacotes do Compendium Studio
│   │   └── updater/         # electron-updater (UpdateService)
│   ├── preload/             # contextBridge: API de IPC tipada (index.d.ts tipa window.vtt)
│   ├── renderer/            # React + PixiJS
│   │   ├── index.html       # Entrada do renderer (CSP definida aqui)
│   │   └── src/
│   │       ├── canvas/      # Palco PixiJS 2D, camadas do mapa, grid, tokens e câmera
│   │       ├── canvas3d/    # Motor e editor de mapas 3D (@pixi/3d): terreno, líquidos, props, iluminação e estúdio do mestre
│   │       ├── dice/        # Dados 3D nativos (Three.js + cannon-es em Web Worker) e preferências locais
│   │       ├── tidy/        # Port React/TS das fichas Tidy 5e Quadrone, CSS e assets (nota 0215)
│   │       ├── styles/      # Folhas de estilo e ordem centralizada da cascata (styles/index.ts, nota 0318)
│   │       ├── startup/     # Abertura em etapas: barra de progresso e carregamento da mesa
│   │       ├── tutorial/    # Tutorial guiado e ajuda: tópicos (dados), destaque e progresso
│   │       ├── components/  # UI (fichas, compêndio, chat/rolagens, tracker de combate, mapas 2D/3D)
│   │       └── store/       # Estado reativo da UI
│   └── shared/              # Tipos da API de IPC (ipc.ts), schemas Zod (ipc-schemas.ts), protocolo de rede e versões
├── e2e/                     # Testes de ponta a ponta (Playwright) com o app de verdade
├── scripts/                 # Scripts do workspace (typecheck, lint, e2e-split, resolve-stack)
├── design/                  # Guia visual e decisões de interface (DESIGN.md, state.md)
└── docs/
    ├── decisions/           # Registro de decisões (NNNN-titulo.md)
    ├── roadmap.md           # Histórico completo do Roadmap (fases, PRs, versões)
    ├── network-protocol.md  # Contrato fechado das mensagens WebSocket
    ├── effects-spec.md      # Catálogo fechado de modificadores/efeitos suportados
    └── *.md                 # Especificações modulares (compendium-studio, teleportation, spell-reactions, paridade)
```

## Especificações em `docs/`

- **`docs/network-protocol.md`:** lista fechada das mensagens JSON trocadas entre Host e clientes (ex.: `Handshake`, `Intent`, `StateSnapshot`, `StatePatch`, `AssetRequest`, `AssetChunk`), com campos e exemplos. Os schemas em `src/shared/` devem seguir exatamente esse contrato.
- **`docs/effects-spec.md`:** catálogo fechado dos tipos de efeito suportados (ex.: `flat_bonus`, `set_base_ac`, `advantage`, `disadvantage`, `resistance`, `immunity`, `grant_proficiency`, `grant_spell`, `weapon_mastery`, `condition`).
- Ambos já existem (criados no início da Fase 1) e são a referência para qualquer código de rede ou de efeitos.
- **Não inventar** mensagens ou tipos de efeito fora desses documentos. Precisou de um novo? Primeiro atualizar o documento, depois o código.

## Regras e Conteúdo (D&D 2024 / SRD 5.2.1)

- **Base:** **SRD 5.2.1** (regras de D&D 2024, licença CC-BY 4.0). O compêndio do SRD vem embutido no app, com a atribuição exigida pela CC-BY 4.0 visível na tela "Sobre" (`components/About.tsx`) e no `NOTICE`.
- **Licenças (nota 0046):** código sob **MIT** (`LICENSE`); o conteúdo do SRD (`srd/data/`, `srd-source/`) continua sob CC-BY 4.0. Textos para o público dizem "compatível com a 5ª edição / SRD 5.2.1": a licença do SRD não cobre as marcas da Wizards of the Coast.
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
- **Edição do bloco de NPC:** a ficha React usa o bloqueio de edição da Quadrone; o mestre salva uma variante publicada da campanha vinculada apenas ao token selecionado, fora de combate, sem alterar a definição original nem o estado de combate da instância (nota 0274). Biografias públicas são separadas das privadas e seguem a identificação precisa do NPC (nota 0281). Diário paginado usa o editor React compartilhado, com revisões, ordem e visibilidade por página (nota 0282). Salvaguardas e perícias preservam totais publicados; treinamento e atributos de perícias são declarados no bloco (notas 0279 e 0286). Ferramentas usam treinamento declarado ou inventário da instância e testes autorizados pelo Host (nota 0287).
- **Grimório de NPC:** usa a mesma apresentação de catálogo e tabelas React da ficha de personagem, com usos, CD, bônus, círculo e ações do bloco; sem espaços ou preparação fictícios (nota 0275).
- **Cabeçalho de NPC:** proficiência e XP do bloco; CA, deslocamentos e sentidos efetivos do token pelo Host; descanso, retrato independente da ficha (modo Token usa a imagem do mapa, nota 0280) e PV individuais (máximo efetivo com ajuste temporário separado, nota 0283) e Dados de Vida do bloco no descanso curto (nota 0284) e concentração autorizados pelo Host; salvaguardas contra a morte e lealdade manual opcional (privada ao mestre) por token para PdMs importantes (nota 0276).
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
- **Ponta a ponta (Playwright, `e2e/`, nota 0073):** `pnpm test:e2e` abre o app de verdade, com o mestre e um jogador em perfis temporários. Localmente as janelas abrem fora do monitor, sem foco (`E2E_SHOW=1` as mostra). Na CI, só no Linux: `scripts/e2e-split.mjs` distribui os testes entre até 12 máquinas pelos tempos da última execução disponível na main e agrupa os testes de janela em uma máquina com Openbox (nota 0381). O mapa é conferido pela interface, sem comparar imagens. As capturas de falha são automáticas. Para as intermediárias, use `E2E_SCREENSHOTS=1`. Os testes de localização dos controles do editor 3D usam Vitest com happy-dom, sem WebGL.
- Testes de integração do processo main para migrações SQLite, hash SHA-256 de assets e handshake de protocolo.

## Importação de compêndios

- A prévia de pacotes do Compendium Studio lê o manifesto v2 em worker do main, sem executar programas. A importação de pequenos pacotes cria rascunhos atomicamente pelo Host, com identidade e referências mapeadas e sem publicação automática. Veja [contrato de importação](docs/compendium-studio.md) e notas 0292–0303. A revisão de regras de personagem usa as mesmas escolhas no motor anterior e prospectivo e exige validação e confirmação. Os blocos de criaturas migráveis atualizam estatísticas e visão sem recriar tokens ou redefinir PV e recursos. A reconciliação de itens em uso usa o mesmo motor dos itens publicados e exige confirmação do plano. As dependências externas são identificadas por origem e travadas na revisão exata do provedor. A troca explícita da revisão ativa protege referências em uso e preserva revisões instaladas. Revisões locais são indexadas em studio-compendium.db; seleções e suas dependências podem virar rascunhos e ser publicadas em grupo. Revisões ativas guardam apenas descritores na campanha; fragmentos de regras nativas usam o AssetStore e são carregados antes de entregar o estado a cada cliente.

Nos detalhes de diários e tabelas, o renderer recebe somente hashes de imagens verificadas na revisão selecionada. Mídias externas permanecem indisponíveis (nota 0317).

A seleção de pasta do Studio procura apenas o manifesto na raiz escolhida ou em `projeto_rpg/`, sem percorrer o backup de origem (nota 0307).

Na prévia, o mestre pode vincular identificadores ausentes a regras instaladas. O Host confere tipo, identidade e revisão antes de recalcular o pacote (nota 0314).

Em magias do Studio, compile apenas programas completos equivalentes a uma regra nativa (nota 0319). O Host continua responsável pela conjuração, pelos recursos e pelas rolagens. Programas e suplementos brutos permanecem na biblioteca local.

Reações do Studio usam o evento de origem no Host. Valide o conjunto inteiro de capacidades, inclusive o reembolso e a duração. Confira a [matriz de cobertura](docs/compendium-studio.md#cobertura-das-magias) e as notas 0320, 0322, 0323 e 0325 antes de ampliar os perfis. A interrupção por círculo compara os círculos efetivos e preserva os gastos da magia anulada. A interceptação elemental usa a proposta pendente e reserva o dano extra para o próximo turno do conjurador. A interrupção de um sucesso mantém o menor d20 e só aceita CD declarada pelo mestre em rolagem avulsa.

A cópia `.vttbackup` em Sessão inclui o estado da campanha e os fragmentos e a arte das revisões ativas. O worker confere os vínculos e hashes antes de restaurar uma campanha independente, sem instalar a biblioteca de origem (nota 0305). O JSON de emergência continua disponível separadamente.

A remoção local verifica a mesa em memória, as campanhas indexadas e as travas dos demais pacotes. Preserve o cache compartilhado de assets (nota 0315).

A extensão v1 do manifesto v2 compartilha a revisão dos schemas, a identidade de origem e o cálculo do resumo de conteúdo com o exportador. Versões incompatíveis são recusadas na prévia. Pacotes anteriores sem extensão continuam aceitos (nota 0306).

O navegador do compêndio identifica os livros ativos pela definição verificada que entrou no catálogo. Uma publicação local com o mesmo ID conserva a origem homebrew (nota 0316).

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
- **Documentação modular:** manter especificações extensas em `docs/` para não inflar este arquivo.

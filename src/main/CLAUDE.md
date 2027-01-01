# Processo main: Host, rede, banco e sessão

Complementa o [`CLAUDE.md`](../../CLAUDE.md) da raiz. O main orquestra e faz I/O; regras de D&D ficam em `packages/rules-engine`.

- `net/`: servidor e cliente WebSocket. `table/`: hospedar ou entrar, ponte entre IPC, sessão e rede. `session/`: executor da sessão, um arquivo por área (nota 0049). `db/`: SQLite e migrações. `assets/`: hash, cache e protocolos. `updater/`: atualizações.

## Rede e versões

- **Topologia multiplayer (sem nuvem):**
  - Todos os jogadores instalam o mesmo app. Qualquer instalação pode **hospedar** ou **entrar** em uma campanha (qualquer um pode mestrar).
  - Conexão direta entre máquinas via WebSocket (`ws://`, biblioteca `ws` no processo main) sobre LAN ou rede virtual — sem TLS próprio no Host; o cliente também aceita endereços `https://` / `wss://` para túneis ou proxies TLS (como Cloudflare Tunnel).
  - Cada identidade remota prova posse de uma chave Ed25519 num desafio único do Host. A chave privada fica no `app.db` do jogador; só a chave pública vinculada ao id fica no banco da campanha, fora do estado da sessão. O mestre pode autorizar a chave pública de um jogador antigo no lobby, com a campanha fechada e confirmação por canal independente (notas 0228 e 0254).
  - O mestre escolhe o máximo de jogadores conectados ao hospedar: 8 por padrão, até 20 (nota 0273).
  - Envios de imagens de jogadores têm limites por conexão e por Host, controle de taxa e prazo fixo (nota 0223).
  - **Prazo de ações remotas:** cada `Intent` espera até 30 s pela resposta do Host. A expiração encerra só a espera local, sem reenviar nem cancelar no Host ([nota 0152](../../docs/decisions/0152-prazo-acoes-remotas.md), atualizado pela [nota 0379](../../docs/decisions/0379-limpeza-protocolo-e-midia.md)).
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

## Persistência e assets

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

## Estado, desempenho e diagnóstico

- **Cache de fichas e visão no Host:** a ficha é guardada por registro de personagem e compêndio; o contexto de visão de um mapa vale enquanto mapa, tokens, personagens, conteúdo e cena forem os mesmos objetos. O estado da sessão nunca é alterado no lugar ([nota 0265](../../docs/decisions/0265-cache-de-fichas-e-visao.md)).
- **Geometria de cenas 3D no Host:** terreno (altura, aberturas e interior) e luzes embutidas são extraídos uma vez por SHA-256 e compartilhados entre movimento, névoa e visibilidade durante a sessão. Paredes e portas editáveis permanecem no estado do mapa; a extração de paredes embutidas na criação/atualização usa os metadados atuais do catálogo 3D ([nota 0245](../../docs/decisions/0245-cache-geometria-cenas.md)).
- **Estado na tela:** o main manda à tela só o que mudou desde o último estado enviado, numerado; a tela aplica sem trocar os objetos que não mudaram e pede a mesa inteira se perder uma mudança (`src/shared/table-sync/`). Um efeito que consulta o main declara todas as partes do estado de que depende ([nota 0267](../../docs/decisions/0267-mudancas-para-a-tela.md)).
- **Diagnóstico de erros:** o main grava os erros dele e da tela em `<userData>/errors.log`, só neste computador, sem usuário do sistema, endereços de rede nem chaves. "Copiar diagnóstico" (tela "Sobre" e tela de falha) põe o fim do registro na área de transferência. Um erro inesperado numa ação entra no registro do Host ([nota 0272](../../docs/decisions/0272-diagnostico-de-erros.md)).

## Regras da mesa

- **Alvos de combate:** o Host valida os IDs indicados em ataques, salvaguardas forçadas e partes de magia pela detecção atual e pelo mapa da origem. O mestre adjudica efeitos sobre criaturas não detectadas (nota 0226). O alvo marcado no mapa é o alvo inicial dos ataques, magias e salvaguardas, pela regra única de `components/marked-targets.ts` ([nota 0310](../../docs/decisions/0310-alvo-marcado-nos-formularios.md)). A fila de combate enviada aos jogadores acompanha a mesma detecção em snapshots e patches (nota 0230).
- **Voz:** `net/voice-room.ts` guarda quem está na sala, quem o mestre silenciou e a conversa reservada, só em memória, e repassa os sinais de conexão. O som só passa pelo Host para quem não tem caminho direto; ele o entrega a quem pode ouvir e descarta o que chegaria atrasado (notas 0398 e 0400).
- **Modelos GLB das miniaturas:** `assets/glb.ts` confere limites, compressão e que nada venha de fora do arquivo, antes de guardar e ao vincular a um token; só o mestre escolhe (nota 0397).
- **Elevação de tokens:** o Host distingue voo, escalada e reposicionamento do mestre. O deslocamento efetivo e a altura da parede vêm do estado da mesa, não do cliente (nota 0225).
- **Teleporte de magias:** resolução declarativa em `Spell.resolution`, com alcance calculado pelo motor. O Host valida o destino e usa a geometria de apoio dos modelos salva na cena. A prévia e os efeitos visuais são locais, derivados do estado autorizado e filtrado. Limitações, formato e comportamento em 2D/3D: [docs/teleportation.md](../../docs/teleportation.md).
- **Áreas de magia por turno:** o Host guarda os dados mecânicos da conjuração no gabarito duradouro; limpar o chat não encerra a automação. Os dados internos ficam no Host (nota 0241). A campanha preserva áreas duradouras de conjurações, inclusive seu tempo restante (nota 0252).
- **Sinais no mapa:** fora de combate, o Host valida o ponto e envia o evento temporário apenas a quem enxerga a célula. As câmeras permanecem independentes (nota 0256).
- **Modelos de encontro:** o mestre guarda composições do compêndio, posições relativas, equipamento, quantidades e tabelas de saque por variante. O Host instancia novos tokens e um registro de encontro independente, sem iniciar combate nem alterar o modelo (nota 0244).
- **Tabelas aleatórias:** o mestre cria, cola ou importa tabelas de encontros, tesouros e texto na campanha; só ele as recebe, e o Host rola tudo e escreve o resultado no chat. As tabelas prontas usam só o SRD ([nota 0324](../../docs/decisions/0324-tabelas-aleatorias.md)). As criaturas sorteadas viram, depois da revisão do mestre, tokens e um encontro salvo ([nota 0326](../../docs/decisions/0326-encontros-das-tabelas.md)). Sem tabela, o Host sorteia o grupo pelo orçamento de XP; os ambientes das criaturas são sugestão nossa, em `rules-engine/src/content/`, e o mestre os muda por campanha ([nota 0327](../../docs/decisions/0327-sorteio-de-encontros.md)). Itens e moedas sorteados, por tabela ou pelo nível do grupo, vão para o saque ou para um personagem depois da revisão do mestre; as quantias são nossas ([nota 0328](../../docs/decisions/0328-tesouros.md)).

## Personagens

- **Acesso às fichas (0404)** O Host valida dono, editores e leitores e projeta apenas os dados autorizados. A troca atualiza os tokens do personagem. Cada NPC independente guarda a própria identidade ao sair do mapa.

- **Personagens e fichas:** o personagem pertence à campanha (`<campanha>.db` do Host) e é criado **dentro da sessão**, por `Intent` ao Host; o mestre acompanha ao vivo e pode editar as escolhas de qualquer personagem. O estado guarda só as escolhas; cada app calcula a ficha no processo main com o motor (ver `docs/decisions/0029-personagens-na-sessao.md`).
- **Cópia offline (complemento, adiada; nota 0034):** cada jogador mantém cópia local do personagem (lista de escolhas + inventário).
  - **Lista de escolhas** (construção do personagem): fora da sessão o jogador pode editar (ex.: subir de nível entre sessões); ao reconectar, o Host compara o hash e exibe o *diff* das escolhas para o mestre aprovar ou rejeitar antes de aplicar.
  - **Inventário:** durante a sessão é alterado só via `Intent` ao Host. Fora da sessão é somente leitura no cliente (o Host é a fonte da verdade e reenvia o inventário ao reconectar).

## Definições de criatura, personagens e instâncias de token

Estas são regras de modelagem e critérios para a implementação; a disponibilidade de cada operação depende dos contratos vigentes.

- **Definição de criatura:** a entrada de monstro do compêndio (identificada por `monsterId`) fornece estatísticas e ações de referência. É compartilhada como fonte, não como estado de combate mutável. Editar uma definição é uma operação de conteúdo distinta de editar uma criatura na mesa.
- **Monstro independente:** cada token (identificado por `tokenId`) criado a partir da mesma definição possui seu próprio estado de combate: PV atuais e temporários, máximo/ajustes específicos da instância quando suportados, condições, usos de recursos, recargas e demais efeitos. Alterar um deles não altera a definição nem os outros tokens. Não usar `monsterId` como chave de estado ou alvo de uma edição de instância.
- **Token vinculado a personagem:** o vínculo explícito por `characterId` representa o mesmo personagem da campanha; ficha, inventário e estado do personagem pertencem ao registro do personagem, não a uma cópia por token. Alterações nesse registro refletem em todos os tokens vinculados a ele. Posição, orientação, elevação e outros dados próprios do mapa continuam pertencendo ao token.
- **Valores derivados vs. estado mutável:** a ficha derivada é calculada pelo motor a partir das fontes e modificadores. PV atuais/temporários, gastos e condições são estado de execução autorizado pelo Host; ajustes de valores derivados devem alterar a fonte/modificador apropriado, não o resultado calculado.
- **Fluxo:** identificar explicitamente o alvo (`tokenId` para o monstro independente; `characterId` para o estado do personagem vinculado), enviar a intenção existente, validar permissões no Host, persistir e transmitir o estado correto. Se o contrato não suportar uma operação, evoluí-lo conforme as regras do projeto, sem editar estado local nem recorrer à definição compartilhada.
- **Regressão:** mudanças nesse fluxo devem testar dois tokens independentes do mesmo monstro (editar um não muda o outro nem a definição) e tokens vinculados ao mesmo personagem (estado do personagem compartilhado, dados do mapa independentes), incluindo sincronização e persistência quando aplicáveis.

## Distribuição

- **Distribuição e atualização automática (nota 0048):** uma tag `vX.Y.Z` faz o GitHub Actions (`release.yml`) gerar os builds (Windows e Linux AppImage; sem Mac, nota 0233) com electron-builder num **rascunho** de release; o dono confere e publica. O app (`src/main/updater/`) confere as releases ao abrir e a cada 4 horas, baixa em segundo plano e instala ao fechar, via **`electron-updater`**. Processo de release no `CONTRIBUTING.md`.
  - Integridade garantida pelo hash `sha512` dos artefatos (`latest.yml`) e pelo controle do repositório. O binário **não** usa certificado pago de code signing, então:
    - **Windows:** aviso do SmartScreen na instalação inicial é esperado.

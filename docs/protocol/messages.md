# Mensagens do protocolo

Parte do [protocolo de rede](../network-protocol.md).

## 2. Catálogo de mensagens

| Tipo              | Direção          | Resumo |
|-------------------|------------------|--------|
| `Handshake`       | cliente → Host   | Primeira mensagem da conexão. |
| `HandshakeChallenge` | Host → cliente | Desafio único de identidade. |
| `HandshakeProof` | cliente → Host | Chave pública e assinatura do desafio. |
| `HandshakeAccept` | Host → cliente   | Conexão aceita; segue um `StateSnapshot`. |
| `HandshakeReject` | Host → cliente   | Conexão recusada; o Host fecha o socket. |
| `Intent`          | cliente → Host   | Pedido de ação. O cliente nunca altera estado local. |
| `IntentResult`    | Host → cliente   | Resultado do processamento de um `Intent` (só para quem enviou). |
| `StateSnapshot`   | Host → cliente   | Estado visível para aquele cliente, com as últimas entradas do chat. |
| `StatePatch`      | Host → clientes  | Mudança incremental de estado (broadcast). |
| `StateTransferChunk` | Host → cliente | Parte de um snapshot ou patch grande (nota 0227). |
| `ChatHistoryRequest` | cliente → Host | Pede entradas antigas do chat, anteriores à janela do snapshot. |
| `ChatHistory`     | Host → cliente   | Resposta com as entradas pedidas. |
| `AssetRequest`    | cliente → Host   | Pede um asset pelo hash SHA-256. |
| `AssetChunk`      | Host → cliente   | Pedaço de um asset. |
| `AssetUploadChunk`| cliente → Host   | Envia um pedaço de imagem ou vídeo ao Host (nota 0379). |
| `AssetUploadAck`  | Host → cliente   | Confirma que o asset enviado foi verificado e armazenado. |
| `MapPing`         | Host → clientes  | Sinal temporário no mapa (fora de snapshots e histórico; seção 2.13). |
| `VoiceCommand`    | cliente → Host   | Entrar e sair da voz, mudo, controles do mestre e sinais de conexão (seção 2.14). |
| `VoiceRoster`     | Host → cliente   | A sala de voz como aquele cliente a vê. |
| `VoiceSignal`     | Host → cliente   | Sinal de conexão vindo de outro participante. |
| `VoiceAudio`      | Host → cliente   | Som de um participante sem caminho direto até aquele cliente. |
| `Ping`            | ambos            | Keep-alive. |
| `Pong`            | ambos            | Resposta ao `Ping`. |
| `Error`           | ambos            | Erro que não pertence a um `Intent` específico. |

### 2.1 `Handshake`

```json
{
  "type": "Handshake",
  "id": "6f1c…",
  "payload": {
    "protocolVersion": 1,
    "appVersion": "0.1.0",
    "playerId": "b2e4…",
    "displayName": "Ana",
    "sessionPassword": "opcional"
  }
}
```

- `playerId`: UUID estável, gerado na primeira execução do app e salvo em `app.db`.
- `sessionPassword`: opcional; exigido só se o Host definiu senha para a mesa.

Regras:
- O Host aguarda a conclusão do handshake autenticado por até **10 s** após abrir a conexão. Se não concluir, fecha o socket com o código `1008`.
- Antes de `HandshakeAccept`, somente `Handshake` e a `HandshakeProof` correspondente ao desafio pendente são processados; as demais mensagens são ignoradas.
- `protocolVersion` diferente do Host → `HandshakeReject` com `reason: "protocol_mismatch"`.
- As recusas preliminares são conferidas nesta ordem: `protocol_mismatch`, `bad_password`, `duplicate_player`, `session_full`. O Host repete essas verificações ao receber a prova. Depois do `HandshakeReject`, fecha o socket.
- Se passar, o Host responde `HandshakeChallenge` (com `replyTo` igual ao id do `Handshake`): `{ campaignId: UUID, nonce: string }`, com nonce aleatório de 32 bytes em hexadecimal minúsculo. O cliente responde `HandshakeProof` (com `replyTo` igual ao id do desafio): `{ publicKey: string, signature: string }`, chave Ed25519 SPKI DER (88 caracteres hexadecimais minúsculos) e assinatura (128 caracteres hexadecimais minúsculos).
- A assinatura Ed25519 cobre os bytes UTF-8 de `JSON.stringify(['vtt-player-identity-v1', campaignId, playerId, nonce])`. O desafio é usado uma vez, na mesma conexão, dentro do prazo original de handshake. Não é aceito nenhum `Intent` nem enviado snapshot antes da prova.
- O Host vincula a chave pública ao `playerId` novo no banco da campanha antes de aceitar a conexão. Para um id conhecido, exige a chave registrada e uma assinatura válida. Ids legados sem chave são recusados até o mestre autorizar o vínculo localmente (nota 0228). A chave privada fica no `app.db` do jogador e não trafega. A senha continua sendo a autorização de entrada na mesa, não a identidade do jogador.
- `duplicate_player` vale também para o `playerId` do mestre, que está sempre conectado: ninguém entra pela rede com a identidade dele.

### 2.2 `HandshakeAccept`

```json
{
  "type": "HandshakeAccept",
  "id": "…", "replyTo": "6f1c…",
  "payload": {
    "protocolVersion": 1,
    "hostAppVersion": "0.1.0",
    "campaignId": "c9a0…",
    "campaignName": "A Mina Perdida",
    "role": "player"
  }
}
```

- `replyTo`: id do `Handshake` inicial; somente após `HandshakeProof` válido.
- `role`: `"gm"` | `"player"`. O mestre é o próprio Host; conexões remotas entram como `"player"`.

### 2.3 `HandshakeReject`

```json
{
  "type": "HandshakeReject",
  "id": "…", "replyTo": "6f1c…",
  "payload": { "reason": "protocol_mismatch", "message": "Atualize o app", "hostProtocolVersion": 2 }
}
```

| `reason`              | `message` exibida (pt-BR) |
|-----------------------|---------------------------|
| `protocol_mismatch`   | `"Atualize o app"` |
| `bad_password`        | `"Senha da mesa incorreta"` |
| `duplicate_player`    | `"Este jogador já está conectado"` |
| `session_full`        | `"A mesa está cheia"` |
| `identity_invalid` | `"Credencial de jogador inválida"` |
| `identity_required` | `"Identidade antiga sem credencial. Peça ao mestre para autorizar a chave."` |
| `identity_unavailable` | `"Não foi possível registrar a identidade do jogador"` |

### 2.4 `Intent`

```json
{
  "type": "Intent",
  "id": "a1b2…",
  "payload": { "kind": "token.move", "data": { "tokenId": "…", "to": { "x": 300, "y": 500 } } }
}
```

`kind` precisa ser um dos tipos da seção 3. `data` é validado pelo schema do `kind`.

### 2.5 `IntentResult`

```json
{ "type": "IntentResult", "id": "…", "replyTo": "a1b2…", "payload": { "status": "applied", "rev": 42 } }
{ "type": "IntentResult", "id": "…", "replyTo": "a1b2…", "payload": { "status": "rejected", "code": "not_allowed", "message": "Você não controla este token" } }
```

| `status`   | Significado |
|------------|-------------|
| `applied`  | Aplicado. `rev` é a revisão do `StatePatch` que contém a mudança. |
| `rejected` | Recusado. `code` ∈ `not_allowed`, `rule_violation`, `internal_error`. |

O cliente aguarda por padrão 30 s pela resposta de cada ação (configurável em `HostClient.connect`). Ao expirar, o cliente encerra a espera local com `internal_error`, sem cancelar nem reenviar a ação no Host: o resultado real pode ser desconhecido e os patches de estado continuam sendo processados. Respostas tardias não reabrem a espera ([nota 0152](../decisions/0152-prazo-acoes-remotas.md), atualizado pela [nota 0379](../decisions/0379-limpeza-protocolo-e-midia.md)). Aprovações do mestre usam propostas explícitas no estado da sessão.

### 2.6 `StateSnapshot`

```json
{ "type": "StateSnapshot", "id": "…", "payload": { "rev": 41, "state": { }, "chatFrom": 1340 } }
```

- Enviado logo após `HandshakeAccept` e sempre que o cliente precisar ressincronizar (ver 2.7).
- `state` é o estado visível para aquele cliente (seção 2.12), no formato `SessionState` (seção 5).
- **Janela do chat** (nota 0047): `state.chat` leva só as últimas `CHAT_WINDOW = 200` entradas. `chatFrom` é a posição da primeira delas no log completo (0 quando o log cabe inteiro). Sem a janela, o snapshot de uma campanha longa passava do limite de 1 MB por mensagem. Os `StatePatch` seguintes acrescentam entradas ao fim, como antes; as anteriores vêm por `ChatHistoryRequest` (2.8.1).

### 2.7 `StatePatch`

```json
{
  "type": "StatePatch",
  "id": "…",
  "payload": {
    "rev": 42,
    "baseRev": 41,
    "ops": [ { "op": "replace", "path": "/tokens/t1/position", "value": { "x": 300, "y": 500 } } ]
  }
}
```

- `ops` segue **JSON Patch (RFC 6902)**, restrito a `add`, `remove` e `replace`.
- `chatViewChanged?: true` (versão 229) sinaliza que a visibilidade de entradas antigas do chat mudou para aquele cliente.
- `rev` cresce de 1 em 1 por sessão. O cliente aplica um patch só se `baseRev` for igual à revisão local. Se houver lacuna, o cliente descarta o patch e manda `Intent` `session.resync`; o Host responde com `StateSnapshot`.
- Cada cliente recebe o patch filtrado para o que pode ver (seção 2.12). O `rev` é o mesmo para todos; um patch pode chegar com `ops` vazio.
- O diário de personagem usa patches por entrada (`/characters/<id>/journal/<índice>`); para terceiros, o Host recalcula os índices da lista compartilhada. Tornar uma anotação privada remove a entrada da visão pública. A lista inteira só é necessária ao inicializar o campo legado ou quando não há estado anterior para projetar o patch.

### 2.7.1 `StateTransferChunk`

Quando o JSON UTF-8 de um `StateSnapshot` ou `StatePatch` filtrado excede 1 MiB, o Host o divide em partes de 512 KiB de bytes brutos (Base64). Cada mensagem tem `payload: { transferId: UUID, messageType: "StateSnapshot" | "StatePatch", totalBytes: int, index: int, data: string }`. O índice começa em zero, as partes chegam em ordem, e `totalBytes` é o tamanho do JSON original, limitado a 32 MiB. Não há intercalamento de revisões. O cliente monta uma transferência por vez, valida o JSON UTF-8 e o schema da mensagem completa e publica o estado atomicamente. O prazo é de 30 s; após aceitar o handshake, o cliente tem esse prazo para receber o primeiro snapshot. Mensagens pequenas mantêm o formato anterior. Um patch acima do teto tenta um snapshot; se este não couber, o Host fecha a conexão. Códigos de fechamento: `4010` (estado grande demais), `4011` (cliente lento), `4012` (estado inválido) e `4013` (prazo expirado). Ver nota 0227.

### 2.8 `AssetRequest`

```json
{ "type": "AssetRequest", "id": "r1…", "payload": { "sha256": "9f86d081…" } }
```

- `sha256`: 64 caracteres hexadecimais minúsculos.
- O cliente pede um asset quando o estado o referencia (`background` de um mapa, `image` de um token) e ele não está no cache local. Pedidos repetidos do mesmo hash, enquanto o primeiro não termina, viram um só.
- O Host verifica se a visão atual de quem pediu contém uma referência ao arquivo no mapa, marcador revelado, token, retrato ou evento de combate. Um hash privado recebe `asset_not_found` mesmo quando o arquivo existe. Para atribuir um retrato, o jogador precisa de uma referência visível ou de um dos últimos 32 envios verificados na conexão.
- Se a mesma imagem aparecer em outro elemento público, ela já está disponível por essa referência. Remover um marcador revelado não apaga cópias baixadas.

### 2.8.1 `ChatHistoryRequest` / `ChatHistory`

```json
{ "type": "ChatHistoryRequest", "id": "h1…", "payload": { "before": 1340, "limit": 200 } }
{ "type": "ChatHistory", "id": "…", "replyTo": "h1…", "payload": { "from": 1140, "entries": [ ] } }
```

- Pede as até `limit` (1 a 200) entradas imediatamente anteriores à posição `before` do log. A resposta traz as entradas em ordem e `from`, a posição da primeira (`before − entries.length`).
- As entradas vêm filtradas para quem pediu, como no snapshot (seção 2.12): cada entrada ocupa a mesma posição para todos.
- A página pode trazer menos entradas para caber em um quadro de 1 MiB. O próximo pedido usa `from` como `before`.
- `before` além do fim do log é tratado como o fim. Sem entradas (`before` = 0), `entries` vem vazio.

### 2.9 `AssetChunk`

```json
{
  "type": "AssetChunk",
  "id": "…", "replyTo": "r1…",
  "payload": {
    "sha256": "9f86d081…",
    "mime": "image/webp",
    "totalSize": 2483120,
    "index": 0,
    "count": 4,
    "data": "<base64>"
  }
}
```

- Pedaços de até **512 KiB** de dados brutos, antes do Base64, enviados em ordem (`index` de `0` a `count - 1`). Todos repetem `sha256`, `mime`, `totalSize` e `count`.
- Tamanho máximo de um asset: **32 MiB** (`totalSize`).
- O cliente junta os pedaços, recalcula o SHA-256 e descarta o asset se o hash não bater, se faltar ou sobrar pedaço, ou se o tamanho for diferente de `totalSize`. O cliente mantém até 8 pedidos ao mesmo tempo. Sem nenhuma resposta do Host a eles por **30 s**, os pedidos falham.
- Asset inexistente → `Error` com `code: "asset_not_found"` e `replyTo` do pedido.
- MIME permitidos: `image/png`, `image/jpeg`, `image/webp`, `image/svg+xml`, `video/webm`, `video/mp4`, `application/json` (mapas 3D), `model/gltf-binary` (miniaturas, até 16 MiB, sem arquivos externos; desde a 309) e áudio (`audio/mpeg`, `audio/ogg`, `audio/wav`, `audio/flac`). O tipo é conferido pelo conteúdo e não pela extensão; SVG exige validação estática do documento inteiro.

O Host lê o arquivo de forma assíncrona e monta um único pedaço por vez (nota 0246). Cada jogador tem um download ativo e até 32 pedidos na fila, sem prazo enquanto espera. Iniciado, o download é cancelado se passar 25 segundos sem entregar um pedaço, ou 5 minutos no total. A taxa é de até 8 MiB/s de dados brutos, e, depois de uma rajada inicial, a fila anda a até 8 pedidos/s. Se a fila de saída do socket passar de 1 MiB, a leitura do próximo pedaço aguarda; o Host também espera a confirmação de escrita de cada frame antes de avançar. Pedidos além da fila são recusados, com avisos agrupados para não inflar a própria fila. O limite de 32 MiB por asset e as mensagens existentes não mudam.

### 2.9.1 `AssetUploadChunk` / `AssetUploadAck`

```json
{
  "type": "AssetUploadChunk",
  "id": "u1…",
  "payload": {
    "uploadId": "up1…",
    "sha256": "9f86d081…",
    "mime": "image/webp",
    "totalSize": 124512,
    "index": 0,
    "count": 1,
    "data": "<base64>"
  }
}
{ "type": "AssetUploadAck", "id": "…", "replyTo": "u1…", "payload": { "sha256": "9f86d081…" } }
```

- Permite que um jogador conectado envie uma imagem ou vídeo (`image/png`, `image/jpeg`, `image/webp`, `image/svg+xml`, `video/webm` ou `video/mp4`, até 32 MiB; SVG até 1 MiB; nota 0379) ao armazenamento do Host antes de referenciá-lo num `Intent` (ex.: `portrait` em `character.update`).
- Todos os pedaços de um mesmo envio compartilham `uploadId`, em ordem (`index` de `0` a `count - 1`). Ao receber o último pedaço, o Host valida tamanho, assinatura MIME e SHA-256, grava no `AssetStore` e responde `AssetUploadAck` com `replyTo` igual ao `id` do último pedaço (ou `Error` com `code: "invalid_message"` em caso de falha).

- O Host limita bytes e envios em andamento por conexão e por mesa, além de limitar a taxa de início e processamento de pedaços. A reserva cobre os dados acumulados e a cópia final. O envio expira em até 30 s a partir do primeiro pedaço aceito; a reserva também é liberada ao concluir, falhar, desconectar ou encerrar a mesa ([decisão 0223](../decisions/0223-limites-de-envio-de-assets.md)).

### 2.10 `Ping` / `Pong`

```json
{ "type": "Ping", "id": "p1…", "payload": { "t": 1763769600000 } }
{ "type": "Pong", "id": "…", "replyTo": "p1…", "payload": { "t": 1763769600000 } }
```

O Host envia `Ping` a cada 15 s. Sem `Pong` em 30 s, a conexão é considerada morta.

### 2.11 `Error`

```json
{ "type": "Error", "id": "…", "replyTo": "opcional", "payload": { "code": "invalid_message", "message": "…" } }
```

`code` ∈ `invalid_message`, `asset_not_found`, `internal_error`.

### 2.12 Visibilidade

O Host guarda o estado completo e envia a cada cliente só o que ele pode ver, no `StateSnapshot` e no `StatePatch`:

- **Mestre:** vê tudo.
- **Jogador:** uma rolagem com `visibility: "gm"` de outra pessoa chega como `hidden_roll`, sem fórmula, rótulo nem resultado. A entrada continua no log, na mesma posição, para que os índices de `chat` sejam iguais em todos os clientes. Quem rolou sempre vê a própria rolagem (o jogador que rola em segredo para o mestre vê o resultado). Vale igual para as rolagens da ficha (`d20_roll`, `npc_d20_roll`, `damage_roll`) , os ataques (`attack_roll`), as salvaguardas forçadas (`save_roll`) e o dano de maestria (`mastery_damage`), o dano de magia (`spell_damage`) e o dano de traço de monstro (`trait_damage`) com `visibility: "gm"`.
- **Revelação de dados no chat:** `damage_applied` e a cura derivada (`spell_applied`) podem trazer `revealWith`, o ID da entrada que causou o resultado. O Host omite o vínculo quando o jogador não pode ver a origem e os alvos relevantes. A perda de Concentração pode trazer `revealWith` para a salvaguarda que a causou. Os avisos de remoção de condições e efeitos apontam para a perda correspondente. `death_state` e mudanças de condição ao cair ou recuperar PV podem apontar para o evento de dano, cura ou salvaguarda que as causou. O cliente só adia a apresentação se a rolagem estiver em animação; o estado da mesa e o histórico não mudam por causa desse atraso.
- **Filas de combate** (nota 0230): o mestre vê todas. Para cada jogador, propostas de dano exigem detecção precisa do alvo e acesso à rolagem de origem, mesmo fora da janela do chat. Ataques pendentes também exigem detecção precisa, exceto para quem pode decidir: com detecção imprecisa, esse jogador recebe o alvo com o mesmo identificador do sinal no mapa, mas como "Desconhecido" e sem as notas da rolagem. Salvaguardas de Resistência Lendária (`pendingSaves`) são exclusivas do mestre. Uma salvaguarda com inspiração segue a detecção do alvo e, se a origem for privada, só o dono recebe os dados necessários para decidir. Mudanças de detecção também removem, atualizam ou restauram essas entradas em patches, sem alterar a fila do mestre nem reescrever o histórico já enviado.
- **Personagens** e as rolagens de atributos (`ability_roll`) são vistos por todos, inclusive os PV dos personagens.
- **Iniciativa** (nota 0039): todos veem a ordem do combate, mas o valor da iniciativa de um token que não é personagem só chega ao mestre e aos donos do token. Para os outros, o combatente chega com `initiative: null` (no `StateSnapshot` e no `replace` de `/combat`), e o resultado desse token some da entrada `initiative_roll`.
- **PV de tokens** que não são personagens (monstros, objetos): só o mestre e os donos do token (`ownerIds`) veem. Para os outros, o token chega com `hp: null` no `StateSnapshot` e no `add` do token, e as operações em `/tokens/<id>/hp` não são enviadas.
- **Usos limitados de monstros** (`uses` do token, nota 0064): a mesma regra dos PV; para os outros, chegam vazios e as operações em `/tokens/<id>/uses` não são enviadas. A entrada `recharge_roll` chega a eles como `hidden_roll`.
- **Proficiências de salvaguarda (251):** definições de criaturas no conteúdo da campanha aceitam `saveProficiencies` opcional, mapa parcial de atributo para booleano. Ausência não informa proficiência; `saves` continua a conter totais publicados, que prevalecem. Sem total, proficiência explicitamente verdadeira soma o bônus de ND ao modificador. O Host aplica a mesma fórmula à prévia, rolagem e concentração. Sem migração dos blocos anteriores.
- **Lealdade (250):** `npcLoyalty` é opcional por token importante, inteiro de 0–20; o mestre altera com `monster.loyalty` e valor esperado. Nulo remove a pontuação. Nunca aparece em snapshots nem patches de jogadores, inclusive donos. Desativar o tipo importante oculta a pontuação sem apagá-la; não automatiza comportamento.
- **PdMs importantes (250):** `npcDeathSaves` é opcional e privado como os PV; ausência mantém a morte normal de monstros. Rola no Host a cada início de turno ou manualmente fora de combate, registra rolagem privada, usa as regras de dano e estabilidade dos personagens. A cura zera a contagem; morto precisa ser revivido antes de curar. Campo persistido por token. Blocos com transformação própria a 0 PV mantêm a regra nativa.
- **PV do NPC (250):** `monster.hp_reset` exige a definição e os PV atuais esperados, sem aceitar fórmulas do cliente. Apenas um token independente, sem forma, invocação ou vínculo a personagem. `roll` rola a fórmula publicada no Host, registra a rolagem privada e mantém os PV correntes de uma criatura ferida (limitados ao novo máximo); uma criatura com PV cheios permanece cheia. `average` usa a média publicada e restaura os PV ao máximo. Ambos preservam PV temporários e não alteram o compêndio nem outros tokens.
- **Tokens ocultos** (nota 0070): um token com `hidden: true` só existe no estado do mestre. Para qualquer jogador que não é mestre, o token não vem no `StateSnapshot` nem nos patches de campos dele; ao esconder ou revelar um token (`token.hidden`), o Host emite `remove` ou `add` em `/tokens/<id>` no `StatePatch` (se o token revelado também estiver visível sob a névoa de guerra). Também (nota 0071):
  - **Luzes:** as luzes presas a um token oculto (`attach.tokenId`) não chegam em `maps[id].lights`. Esconder ou revelar o token reenvia `/maps/<id>/lights` (revisão de 28/11/2026).
  - **Combate:** os combatentes ocultos e os efeitos temporários deles não chegam. Na vez de um deles, o combate chega com `hiddenTurn: true`, e `turn` não vale. Só com ocultos, `combat` chega `null`. Esconder ou revelar reenvia `/combat`.
  - **Log:** ao gravar, o Host anota em `concealed` os tokens ocultos (que não são de personagem) citados na entrada; o campo nunca chega aos jogadores, e vale o momento do acontecimento. Se o alvo é um deles, a entrada chega como `hidden_roll` com `silent: true` (ocupa a posição, não aparece); nas listas (`results`), só o resultado dele some; se é quem age sobre um alvo visível, o nome chega como "Desconhecido".
- **Névoa de guerra** (nota 0056):
  - Em `maps[id].fog.explored`, cada jogador recebe apenas a própria entrada (`playerId`), nunca a memória de exploração de outros jogadores.
  - Tokens que o jogador não controla (`ownerIds` não inclui `playerId`) só chegam ao cliente quando ao menos uma célula ocupada pelo token está visível naquele instante (fora da névoa manual e, com névoa automática ativa, dentro do alcance de visão atual de ao menos um token do jogador no mesmo mapa). Células apenas "lembradas" (exploradas anteriormente, mas fora da visão atual) mostram o terreno sombreado, mas não revelam tokens alheios. O Host gera `add`/`remove` em `/tokens/<id>` no `StatePatch` conforme tokens entram ou saem da visão do jogador.

### 2.13 `MapPing`

O Host envia `{ mapId, point: { x, y }, playerId }` ao mestre e aos jogadores com visão atual da célula, incluindo o remetente. O Host determina o autor pela conexão. As coordenadas usam unidades de mundo. A memória de exploração não dá visibilidade. A ocupação considera os tokens visíveis ao remetente para preservar o sigilo de tokens ocultos.

O sinal dura 1,8 s na tela e mantém a câmera no lugar. O `IntentResult` usa a revisão atual. O sinal fica fora de snapshots, patches e histórico.

- SVG estático é um formato de imagem nos assets, com MIME `image/svg+xml`. O Host valida o documento XML completo antes de armazenar; o cliente valida novamente ao baixar. A resposta usa CSP com sandbox e bloqueia recursos externos. Nota 0298 (versão 267).

### 2.14 Voz

Desde a versão 310 (nota 0398). O som vai direto entre os participantes por WebRTC; o Host guarda a sala, em memória, e repassa os sinais. Desde a versão 311 (nota 0400), quem não tem caminho direto até alguém manda o som pela mesa. Nada entra no estado da sessão, nos snapshots nem na campanha salva.

- **`VoiceCommand`**: `{ action: "join", muted }`, `{ action: "leave" }`, `{ action: "mute", muted }`, `{ action: "signal", to, session, data }`, `{ action: "audio", to, data }`, `{ action: "silence", playerId, silenced }` e `{ action: "private", playerIds }`. `silence` e `private` são só do mestre, e o mestre não pode ser silenciado. Um comando sem permissão, ou de quem não está na voz, é ignorado, sem resposta.
- **`data`** de um sinal: `{ kind: "description", type: "offer" | "answer", sdp (até 20000) }` ou `{ kind: "candidate", candidate (até 1000), sdpMid, sdpMLineIndex }`. `session` identifica a entrada de quem recebe; um sinal para uma entrada antiga é descartado.
- **`VoiceRoster`**: `{ members: { playerId, session, muted, silenced, audible }[], privateWith: string[] | null }`, enviado a todos os conectados a cada mudança e a quem entra na mesa. `audible` diz se o destinatário e aquele participante se ouvem agora. `privateWith` só vem para quem está na conversa reservada.
- **`VoiceSignal`**: `{ from, session, data }`, com a entrada de quem enviou.
- **`VoiceAudio`**: `{ from, data }`. `data` é um pacote Opus de 40 ms, mono, em base64 (até 2000 caracteres). No comando `audio`, `to` lista até 64 participantes; o Host entrega só a quem pode ouvir quem fala e descarta o som de quem está silenciado. Os pacotes seguem a ordem da conexão. Host e cliente descartam pacotes quando a fila de saída passa de 512 KiB.
- Cada participante aplica a lista: não envia som a quem não é `audible`, para de enviar se foi silenciado e não toca quem está silenciado.
- O Host aceita até 600 comandos e 400 pacotes de som por pessoa a cada 10 s.

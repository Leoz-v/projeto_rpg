# Protocolo de Rede (Host ↔ Cliente)

> **Contrato fechado.** Só existem as mensagens e os tipos de `Intent` listados aqui. Para criar um novo, primeiro atualize este documento (e `PROTOCOL_VERSION`, se a mudança for incompatível) e só depois o código. Os schemas Zod em `src/shared/protocol/` devem seguir este arquivo exatamente.

- **Versão do protocolo:** `PROTOCOL_VERSION = 83` (a 61 traz o efeito `aura` no catálogo, nota 0100; a 62, as auras ao morrer e passivas, nota 0101; a 63, a área e as cargas dos usos de item, nota 0102; a 64, o efeito `spell_boost` e o `bonusOnce` das partes de magia, nota 0103; a 65, os ataques no turno, `use` e `damageType` no `attack.make`, `pact` no `inventory.update` e `combat.turnAttacks`, nota 0104; a 66, o que muda um ataque: `mastery` no `attack.make` e no ataque que espera, os efeitos temporários `studied`, `steady`, `hamstring`, `staggering` e `sundering`, nota 0105; a 67, as reações e o resto dos ataques: `instanceId` no `damage.react`, o efeito temporário `defended`, nota 0106; a 68, a Metamagic e os Pontos de Feitiçaria: `metamagic` no `spell.cast` e no `spell_cast`, `careful` e `heightened` no `spell.effect`, `spell_slot.convert` e `spell_slot.create`, `created` nos espaços gastos, `advantage` na Concentração, nota 0109; a 69, a Metamagic depois da rolagem e o Overchannel: `spell.metamagic`, a entrada `metamagic_roll`, `rerollOf` no `attack_roll`, `overchannel` no `spell.cast` e no `spell_cast`, nota 0110; a 70, os recursos convertidos: `slot` e `slots` no `feature.use`, nota 0111; a 71, o descanso, a Inspiração Heroica e a cura: `heroic.set`, `heroicInspiration` no personagem, `amounts` no `feature.use`, nota 0112; a 72, novos tipos de parede em `WallKind`: `secret_door`, `invisible_wall`, `ethereal_wall` e `one_way`, e mascaramento de `secret_door` fechada para jogadores, nota 0113; a 73, as áreas das características: `sculpt` no `spell.effect`, a origem `{ characterId, featureId }` no gabarito, nota 0114; a 74, os itens na ficha e na defesa: `weaponId` no `item.use`, nota 0116; a 75, os itens no ataque e nas reações: `charges` no `item.use`, nota 0117; a 76, as invocações: `summon.place` e `summon.dismiss`, `summon` no token e no `spell_cast`, `follows` no combatente e as entradas `summoned` e `summon_ended`, nota 0119; a 77, os monstros que criam criaturas: `from` com `tokenId` e `actionId` no `summon.place`, `monster.split`, `split` no `damage_applied`, `turnDamage` no combate, `withSummoner` no `summon` do token e o motivo `summoner_gone`, nota 0120; a 78, as formas: `form.start` e `form.end`, `form` no personagem, `shape` no `spell_cast` e a entrada `form_changed`, nota 0121; a 79, retratos/tokens de personagens: `portrait` em `SessionCharacter` e `character.update`, e `AssetUploadChunk`/`AssetUploadAck` para envio de imagens do cliente ao Host; a 80, mira de tokens sincronizada: `token.target` e `targets` em `SessionState`, nota 0122; a 81, a porta do `vision-5e`: modos de visão e de detecção nos tokens, nota 0123; a 82, as formas em outras criaturas: `target` e `willing` no `form.start`, `target` no `form.end`, `form` no token, `concentration` da forma com quem conjurou, `save`, `dc` e o ND `target` no `shape` do `spell_cast`, `form` em `failure` e nos `pendingSaves`, `tokenId` e os motivos `temp_hp` e `saved` no `form_changed`, nota 0124; a 83, as trocas de forma dos monstros: `monster.shift`, `shift` no token, `swap` na forma e a troca de bloco pelo `form.start` num token de monstro, nota 0125)
- **Transporte:** WebSocket puro (`ws://`) sobre rede virtual (Tailscale/ZeroTier). Porta padrão do Host: `47820`.
- **Formato:** um objeto JSON (UTF-8) por frame de texto. Frames binários não são usados.
- **Validação:** toda mensagem recebida, nos dois lados, passa pelo schema Zod antes de qualquer processamento. Mensagem inválida gera `Error` com `code: "invalid_message"` e é descartada. A conexão **não** cai por causa disso.
- **Tamanho máximo de frame:** 1 MiB. Assets maiores trafegam em `AssetChunk`. Um frame maior fecha a conexão com o código WebSocket `1009` (o limite é aplicado antes de ler a mensagem).
- **Lotação:** até 8 jogadores remotos conectados por padrão; o Host pode mudar o limite.

## 1. Envelope

Toda mensagem tem o formato:

```json
{ "type": "<TipoDaMensagem>", "id": "<uuid-v4>", "payload": { } }
```

| Campo     | Tipo           | Descrição |
|-----------|----------------|-----------|
| `type`    | string (enum)  | Um dos tipos da seção 2. |
| `id`      | string (UUID)  | Identificador único da mensagem, gerado por quem envia. |
| `replyTo` | string (UUID)? | Presente em respostas: o `id` da mensagem respondida. |
| `payload` | objeto         | Conteúdo específico do tipo. |

## 2. Catálogo de mensagens

| Tipo              | Direção          | Resumo |
|-------------------|------------------|--------|
| `Handshake`       | cliente → Host   | Primeira mensagem da conexão. |
| `HandshakeAccept` | Host → cliente   | Conexão aceita; segue um `StateSnapshot`. |
| `HandshakeReject` | Host → cliente   | Conexão recusada; o Host fecha o socket. |
| `Intent`          | cliente → Host   | Pedido de ação. O cliente nunca altera estado local. |
| `IntentResult`    | Host → cliente   | Resultado do processamento de um `Intent` (só para quem enviou). |
| `StateSnapshot`   | Host → cliente   | Estado visível para aquele cliente, com as últimas entradas do chat. |
| `StatePatch`      | Host → clientes  | Mudança incremental de estado (broadcast). |
| `ChatHistoryRequest` | cliente → Host | Pede entradas antigas do chat, anteriores à janela do snapshot. |
| `ChatHistory`     | Host → cliente   | Resposta com as entradas pedidas. |
| `AssetRequest`    | cliente → Host   | Pede um asset pelo hash SHA-256. |
| `AssetChunk`      | Host → cliente   | Pedaço de um asset. |
| `AssetUploadChunk`| cliente → Host   | Envia um pedaço de imagem (retrato) ao Host. |
| `AssetUploadAck`  | Host → cliente   | Confirma que o asset enviado foi verificado e armazenado. |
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
- O Host aguarda `Handshake` por até **10 s** após abrir a conexão. Se não chegar, fecha o socket com o código `1008`.
- Qualquer outra mensagem antes de um `HandshakeAccept` é ignorada.
- `protocolVersion` diferente do Host → `HandshakeReject` com `reason: "protocol_mismatch"`.
- As recusas são conferidas nesta ordem: `protocol_mismatch`, `bad_password`, `duplicate_player`, `session_full`. Depois do `HandshakeReject`, o Host fecha o socket.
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

- `role`: `"gm"` | `"player"`. O mestre é o próprio Host; conexões remotas são sempre `"player"` no protocolo 1.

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
{ "type": "IntentResult", "id": "…", "replyTo": "a1b2…", "payload": { "status": "pending_gm" } }
```

| `status`     | Significado |
|--------------|-------------|
| `applied`    | Aplicado. `rev` é a revisão do `StatePatch` que contém a mudança. |
| `rejected`   | Recusado. `code` ∈ `invalid_intent`, `not_allowed`, `rule_violation`, `gm_rejected`, `internal_error`. |
| `pending_gm` | Aguardando confirmação ou override do mestre. Um `IntentResult` final segue depois. |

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
- `rev` cresce de 1 em 1 por sessão. O cliente aplica um patch só se `baseRev` for igual à revisão local. Se houver lacuna, o cliente descarta o patch e manda `Intent` `session.resync`; o Host responde com `StateSnapshot`.
- Cada cliente recebe o patch filtrado para o que pode ver (seção 2.12). O `rev` é o mesmo para todos; um patch pode chegar com `ops` vazio.

### 2.8 `AssetRequest`

```json
{ "type": "AssetRequest", "id": "r1…", "payload": { "sha256": "9f86d081…" } }
```

- `sha256`: 64 caracteres hexadecimais minúsculos.
- O cliente pede um asset quando o estado o referencia (`background` de um mapa, `image` de um token) e ele não está no cache local. Pedidos repetidos do mesmo hash, enquanto o primeiro não termina, viram um só.
- O Host entrega qualquer asset do seu armazenamento: o hash funciona como nome impossível de adivinhar, e só quem viu a referência no estado sabe pedir.

### 2.8.1 `ChatHistoryRequest` / `ChatHistory`

```json
{ "type": "ChatHistoryRequest", "id": "h1…", "payload": { "before": 1340, "limit": 200 } }
{ "type": "ChatHistory", "id": "…", "replyTo": "h1…", "payload": { "from": 1140, "entries": [ ] } }
```

- Pede as até `limit` (1 a 200) entradas imediatamente anteriores à posição `before` do log. A resposta traz as entradas em ordem e `from`, a posição da primeira (`before − entries.length`).
- As entradas vêm filtradas para quem pediu, como no snapshot (seção 2.12): cada entrada ocupa a mesma posição para todos.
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
- O cliente junta os pedaços, recalcula o SHA-256 e descarta o asset se o hash não bater, se faltar ou sobrar pedaço, ou se o tamanho for diferente de `totalSize`. Sem pedaço novo por **30 s**, o pedido falha.
- Asset inexistente → `Error` com `code: "asset_not_found"` e `replyTo` do pedido.
- MIME permitidos: `image/png`, `image/jpeg`, `image/webp` e `application/json` (documentos de mapa 3D). O tipo é conferido pelos primeiros bytes do arquivo (assinatura ou objeto JSON válido), não pela extensão.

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

- Permite que um jogador conectado envie uma imagem (`image/png`, `image/jpeg` ou `image/webp`, até 32 MiB) ao armazenamento do Host antes de referenciá-la num `Intent` (ex.: `portrait` em `character.update`).
- Todos os pedaços de um mesmo envio compartilham `uploadId`, em ordem (`index` de `0` a `count - 1`). Ao receber o último pedaço, o Host valida tamanho, assinatura MIME e SHA-256, grava no `AssetStore` e responde `AssetUploadAck` com `replyTo` igual ao `id` do último pedaço (ou `Error` com `code: "invalid_message"` em caso de falha).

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

`code` ∈ `invalid_message`, `not_ready`, `asset_not_found`, `internal_error`.

### 2.12 Visibilidade

O Host guarda o estado completo e envia a cada cliente só o que ele pode ver, no `StateSnapshot` e no `StatePatch`:

- **Mestre:** vê tudo.
- **Jogador:** uma rolagem com `visibility: "gm"` de outra pessoa chega como `hidden_roll`, sem fórmula, rótulo nem resultado. A entrada continua no log, na mesma posição, para que os índices de `chat` sejam iguais em todos os clientes. Quem rolou sempre vê a própria rolagem (o jogador que rola em segredo para o mestre vê o resultado). Vale igual para as rolagens da ficha (`d20_roll`, `damage_roll`) , os ataques (`attack_roll`), as salvaguardas forçadas (`save_roll`) e o dano de maestria (`mastery_damage`), o dano de magia (`spell_damage`) e o dano de traço de monstro (`trait_damage`) com `visibility: "gm"`.
- **Propostas de dano** (`proposals`) são a fila de trabalho do mestre: para os jogadores, chegam vazias, e as operações em `/proposals/…` não são enviadas.
- **Personagens** e as rolagens de atributos (`ability_roll`) são vistos por todos, inclusive os PV dos personagens.
- **Iniciativa** (nota 0039): todos veem a ordem do combate, mas o valor da iniciativa de um token que não é personagem só chega ao mestre e aos donos do token. Para os outros, o combatente chega com `initiative: null` (no `StateSnapshot` e no `replace` de `/combat`), e o resultado desse token some da entrada `initiative_roll`.
- **PV de tokens** que não são personagens (monstros, objetos): só o mestre e os donos do token (`ownerIds`) veem. Para os outros, o token chega com `hp: null` no `StateSnapshot` e no `add` do token, e as operações em `/tokens/<id>/hp` não são enviadas.
- **Usos limitados de monstros** (`uses` do token, nota 0064): a mesma regra dos PV; para os outros, chegam vazios e as operações em `/tokens/<id>/uses` não são enviadas. A entrada `recharge_roll` chega a eles como `hidden_roll`.
- **Tokens ocultos** (nota 0070): um token com `hidden: true` só existe no estado do mestre. Para qualquer jogador que não é mestre, o token não vem no `StateSnapshot` nem nos patches de campos dele; ao esconder ou revelar um token (`token.hidden`), o Host emite `remove` ou `add` em `/tokens/<id>` no `StatePatch` (se o token revelado também estiver visível sob a névoa de guerra). Também (nota 0071):
  - **Luzes:** as luzes presas a um token oculto (`attach.tokenId`) não chegam em `maps[id].lights`. Esconder ou revelar o token reenvia `/maps/<id>/lights` (revisão de 28/11/2026).
  - **Combate:** os combatentes ocultos e os efeitos temporários deles não chegam. Na vez de um deles, o combate chega com `hiddenTurn: true`, e `turn` não vale. Só com ocultos, `combat` chega `null`. Esconder ou revelar reenvia `/combat`.
  - **Log:** ao gravar, o Host anota em `concealed` os tokens ocultos (que não são de personagem) citados na entrada; o campo nunca chega aos jogadores, e vale o momento do acontecimento. Se o alvo é um deles, a entrada chega como `hidden_roll` com `silent: true` (ocupa a posição, não aparece); nas listas (`results`), só o resultado dele some; se é quem age sobre um alvo visível, o nome chega como "Desconhecido".
- **Névoa de guerra** (nota 0056):
  - Em `maps[id].fog.explored`, cada jogador recebe apenas a própria entrada (`playerId`), nunca a memória de exploração de outros jogadores.
  - Tokens que o jogador não controla (`ownerIds` não inclui `playerId`) só chegam ao cliente quando ao menos uma célula ocupada pelo token está visível naquele instante (fora da névoa manual e, com névoa automática ativa, dentro do alcance de visão atual de ao menos um token do jogador no mesmo mapa). Células apenas "lembradas" (exploradas anteriormente, mas fora da visão atual) mostram o terreno sombreado, mas não revelam tokens alheios. O Host gera `add`/`remove` em `/tokens/<id>` no `StatePatch` conforme tokens entram ou saem da visão do jogador.

## 3. Catálogo de `Intent`

Cada `kind` tem schema próprio para `data`. A lista cresce conforme as fases do Roadmap, sempre aqui primeiro.

| `kind`            | Fase | `data` | Quem pode |
|-------------------|------|--------|-----------|
| `session.resync`  | 2    | `{}` | todos |
| `chat.message`    | 2    | `{ text: string (1..2000) }` | todos |
| `dice.roll`       | 2    | `{ formula: string, label?: string, visibility: "public" \| "gm" }` | todos |
| `token.move`      | 2    | `{ tokenId: string, to: { x: int, y: int } }` | mestre; jogador só nos próprios tokens |
| `token.update`    | 27   | `{ tokenId: string, rotation?: int (0..359), elevation?: int (-1000..1000) }` (ao menos um campo além do id) | mestre; jogador só nos próprios tokens |
| `token.target`    | 80   | `{ tokenIds: string[] (0..500, sem repetição) }` | todos (jogador não pode mirar token oculto) |
| `map.create`      | 2    | `{ name: string (1..100), width: int (1..200), height: int (1..200), background?: sha256, cellPx?: int (1..4096), scene3d?: sha256 }` | mestre |
| `map.update`      | 23   | `{ mapId: string, name?: string (1..100), width?: int (1..200), height?: int (1..200), scene3d?: sha256 }` (ao menos um campo além do id) | mestre |
| `map.activate`    | 2    | `{ mapId: string }` | mestre |
| `token.create`    | 2    | `{ mapId: string, name: string (1..100), position: { x: int, y: int }, size: Size, monsterId?: string, image?: sha256, ownerIds?: string[], characterId?: string, hpMax?: int (1..100000) }` | mestre |
| `token.remove`    | 2    | `{ tokenId: string }` | mestre |
| `character.create` | 3   | `{ name: string (1..100), ownerId?: string }` | todos; `ownerId` de outra pessoa só o mestre |
| `character.update` | 3   | `{ characterId: string, name?: string, baseScores?: BaseScores, steps?: BuildStep[], portrait?: string \| null }` (ao menos um campo além do id) | dono e mestre |
| `character.roll_scores` | 3 | `{ characterId: string }` | dono (uma vez) e mestre (sempre) |
| `character.remove` | 3   | `{ characterId: string }` | dono e mestre |
| `inventory.add`   | 4    | `{ characterId: string, itemId: string, baseItemId?: string, variantId?: string, spellId?: string, quantity?: int (1..9999) }` | dono e mestre |
| `inventory.remove` | 4   | `{ characterId: string, instanceId: string, quantity?: int (1..9999) }` | dono e mestre |
| `inventory.update` | 4   | `{ characterId: string, instanceId: string, equipped?: boolean, attuned?: boolean, quantity?: int (1..9999), pact?: boolean }` (ao menos um campo além dos ids; `pact` desde a 65) | dono e mestre |
| `item.use`        | 38   | `{ characterId: string, instanceId: string, self: boolean, targetTokenIds: string[] (0..20), option?: int (0..19), templateId?: string, weaponId?: string, charges?: int (1..10) }` (`weaponId` desde a 74, `charges` desde a 75) | dono e mestre |
| `feature.use`     | 42   | `{ characterId: string, featureId: string, targetTokenId?: string, targetTokenIds?: string[] (1..20), damageType?: DamageType, entryId?: string, amount?: int (0..1000), conditions?: Condition[] (menos "exhaustion"), weaponId?: string, slot?: { level: int (1..9) } \| "pact", slots?: int (1..9)[] (1..20), amounts?: int (0..1000)[] (1..20) }` (`targetTokenIds` e `damageType` desde a 47, `entryId` desde a 48, `slot` e `slots` desde a 70, `amounts` desde a 71) | dono e mestre |
| `heroic.set` | 71 | `{ characterId: string, value: boolean }` | mestre |
| `item.read`       | 40   | `{ characterId: string, instanceId: string }` | dono e mestre |
| `item.cast`       | 39   | `{ characterId: string, instanceId: string, spellId: string, charges?: int (0..50) }` | dono e mestre |
| `item.charges`    | 39   | `{ characterId: string, instanceId: string, change: "spend" \| "restore", amount: int (1..50) }` | dono e mestre |
| `items.dawn`      | 39   | `{}` | mestre |
| `inventory.currency` | 4 | `{ characterId: string, currency: { cp, sp, ep, gp, pp: int (0..1000000000) } }` | dono e mestre |
| `adjustment.add`  | 5    | `{ characterId: string, name: string (1..100), effects: Effect[] (1..20) }` | mestre |
| `adjustment.remove` | 26 | `{ characterId: string, adjustmentId: string }` | mestre; o dono do personagem nos efeitos de magia (ajuste com `spell`) |
| `token.effect_remove` | 28 | `{ tokenId: string, effectId: string }` | mestre; jogador nos tokens que controla |
| `monster.use` | 30 | `{ tokenId: string, featureId: string, change: "spend" \| "restore" }` | mestre; jogador nos próprios tokens |
| `save.resolve` | 35 | `{ pendingId: string, useResistance: boolean }` | mestre |
| `inspiration.use` | 45 | `{ characterId: string, entryId: string, selfId?: string }` | dono e mestre |
| `inspiration.discard` | 45 | `{ characterId: string }` | dono e mestre |
| `inspiration.save` | 46 | `{ pendingId: string, inspiration?: { selfId?: string } }` | dono do personagem e mestre |
| `attack.resolve` | 45 | `{ pendingId: string, inspiration?: { selfId?: string } }` | quem atacou, dono do personagem e mestre |
| `monster.cast` | 58 | `{ tokenId: string, spellId: string, actionId?: string }` | mestre; jogador nos próprios tokens |
| `monster.rest` | 30 | `{ tokenId: string }` | mestre |
| `monster.lair` | 30 | `{ tokenId: string, lair: boolean }` | mestre |
| `roll.d20`        | 7    | `{ characterId: string, target: SheetRollTarget, advantage?: boolean, disadvantage?: boolean, visibility: "public" \| "gm" }` | dono e mestre |
| `roll.damage`     | 7    | `{ characterId: string, instanceId: string, critical?: boolean, versatile?: boolean, visibility: "public" \| "gm" }` | dono e mestre |
| `attack.make`     | 8    | `{ attacker: { characterId: string, instanceId: string } \| { tokenId: string, actionId: string }, targetTokenId: string, advantage?: boolean, disadvantage?: boolean, visibility: "public" \| "gm", riders?: { id: string, damageType?: DamageType, options?: string[] (1..5) }[] (0..10), use?: "attack" \| "light" \| "other", damageType?: DamageType, mastery?: WeaponMastery }` (`options` desde a 49; `use` e `damageType` desde a 65; `mastery` desde a 66) | personagem: dono e mestre; token: mestre e donos do token |
| `attack.multi` | 32 | `{ tokenId: string, actionId?: string, option: int (0..9), steps: { actionId: string, targetTokenIds: string[] (0..20), advantage?: boolean, disadvantage?: boolean }[] (1..12), visibility: "public" \| "gm" }` | mestre; jogador nos próprios tokens |
| `save.force`      | 9    | `{ source: { tokenId: string, actionId: string } \| { custom: { name: string (1..100), ability: Ability, dc: int (1..40), damage: { dice: string, type: DamageType }[] (0..5), onSuccess: "half" \| "none", conditions?: Condition[] } }, targetTokenIds: string[] (1..20, sem repetir), against?: { condition?: Condition, source?: "spell" \| "magic" }, visibility: "public" \| "gm", templateId?: string }` | ação do monstro: mestre e donos do token; efeito informado: todos |
| `mastery.use`     | 10   | `{ entryId: string, targetTokenId?: string, advantage?: boolean, disadvantage?: boolean }` | quem fez o ataque e mestre |
| `combat.start`    | 11   | `{ tokenIds: string[] (1..50, sem repetir), surprisedTokenIds?: string[] (0..50) }` | mestre |
| `combat.add`      | 11   | `{ tokenIds: string[] (1..50, sem repetir), surprisedTokenIds?: string[] (0..50) }` | mestre |
| `combat.remove`   | 11   | `{ tokenId: string }` | mestre |
| `combat.set_initiative` | 11 | `{ tokenId: string, initiative: int (-20..60) }` | mestre |
| `combat.next`     | 11   | `{}` | mestre; jogador dono do combatente da vez |
| `combat.previous` | 11   | `{}` | mestre |
| `combat.end`      | 11   | `{}` | mestre |
| `condition.add`   | 12   | `{ target: { characterId: string } \| { tokenId: string }, condition: Condition (menos "exhaustion"), until?: { at: "turn_start" \| "turn_end", tokenId: string } }` (`until` desde a 13) | mestre; jogador no próprio personagem e nos próprios tokens |
| `condition.remove` | 12  | `{ target: { characterId: string } \| { tokenId: string }, condition: Condition (menos "exhaustion") }` | mestre; jogador no próprio personagem e nos próprios tokens |
| `exhaustion.set`  | 12   | `{ target: { characterId: string } \| { tokenId: string }, level: int (0..6) }` | mestre; jogador no próprio personagem e nos próprios tokens |
| `damage.apply`    | 8    | `{ proposalId: string, amount?: int (0..100000) }` | mestre |
| `damage.dismiss`  | 8    | `{ proposalId: string }` | mestre |
| `damage.react`    | 52   | `{ proposalId: string, reactionId: string, damageType?: DamageType, instanceId?: string }` (`instanceId` desde a 67) | dono do personagem alvo e mestre |
| `zero_hp.resolve` | 53 | `{ pendingId: string, featureId?: string }` | dono do personagem e mestre |
| `roll.react` | 55 | `{ characterId: string, featureId: string, entryId: string, part: "roll" \| "damage", sign?: "bonus" \| "penalty", targetTokenId?: string }` | dono do personagem e mestre |
| `monster.react` | 57 | `{ tokenId: string, actionId: string, entryId: string, targetTokenId?: string }` | mestre e quem controla o token |
| `monster.act` | 59 | `{ tokenId: string, actionId: string, targetTokenId?: string }` | mestre e quem controla o token |
| `template.place` | 60 | `{ mapId: string, at: { x: number, y: number }, fromTokenId?: string, source?: { entryId: string, part: int (0..9) } \| { tokenId: string, actionId: string } \| { characterId: string, instanceId: string } \| { characterId: string, featureId: string }, area?: Area, label?: string (1..100) }` (a origem `featureId` desde a 73) | com `source`, quem conjurou (ou o dono do token) e o mestre; sem, todos |
| `template.remove` | 60 | `{ templateId: string }` | quem pôs e o mestre |
| `spell.cast`      | 22   | `{ characterId: string, spellId: string, using: { slot: { level: int (1..9) } \| "pact" } \| "free" \| "ritual", ability?: Ability, metamagic?: { options: MetamagicOption[] (1..2), damageType?: DamageType }, overchannel?: true }` (`metamagic` desde a 68, `overchannel` desde a 69) | dono e mestre |
| `spell.effect`    | 26   | `{ entryId: string, part: int (0..9), targetTokenIds: string[] (1..20), damageType?: DamageType, condition?: Condition (menos "exhaustion"), weaponId?: string, option?: int (0..19), advantage?: boolean, disadvantage?: boolean, templateId?: string, careful?: string[] (1..20), heightened?: string, sculpt?: string[] (1..20) }` (`careful` e `heightened` desde a 68, `sculpt` desde a 73) | dono do personagem que conjurou e mestre |
| `spell.metamagic` | 69   | `{ entryId: string, option: "empowered" \| "seeking", dice?: { result?: int (0..19), group: int (0..19), die: int (0..199) }[] (1..20), damageType?: DamageType }` | dono do personagem que conjurou e mestre |
| `resource.spend`  | 20   | `{ characterId: string, resourceId: string, amount?: int (1..100) }` | dono e mestre |
| `resource.restore` | 20  | `{ characterId: string, resourceId: string, amount?: int (1..100) }` | dono e mestre |
| `spell_slot.spend` | 19  | `{ characterId: string, slot: { level: int (1..9) } \| "pact" }` | dono e mestre |
| `spell_slot.restore` | 19 | `{ characterId: string, slot: { level: int (1..9) } \| "pact" }` | dono e mestre |
| `spell_slot.convert` | 68 | `{ characterId: string, slot: { level: int (1..9) } \| "pact" }` | dono e mestre |
| `spell_slot.create` | 68 | `{ characterId: string, level: int (1..9) }` | dono e mestre |
| `rest.start`      | 18   | `{ kind: "short" \| "long", characterIds: string[] (1..50) }` | mestre |
| `rest.finish`     | 18   | `{}` | mestre |
| `rest.cancel`     | 18   | `{}` | mestre |
| `hit_dice.spend`  | 18   | `{ characterId: string, die: 6 \| 8 \| 10 \| 12 }` | dono e mestre |
| `concentration.set` | 16 | `{ characterId: string, spellId: string }` | dono e mestre |
| `concentration.end` | 16 | `{ characterId: string } \| { tokenId: string }` | dono e mestre |
| `death.set`       | 15   | `{ characterId: string, deathSaves: { successes: int (0..3), failures: int (0..3), stable: boolean, dead: boolean } }` | mestre |
| `hp.change`       | 6    | `{ target: { characterId: string } \| { tokenId: string }, change: { kind: "damage" \| "healing" \| "temp" \| "max", amount: int (0..100000) } }` | mestre; jogador no próprio personagem e nos próprios tokens |
| `fog.manual.paint` | 25  | `{ mapId: string, mode: "cover" \| "reveal", cells: { x: int, y: int }[] (1..2000) }` | mestre |
| `fog.manual.rect` | 25   | `{ mapId: string, mode: "cover" \| "reveal", from: { x: int, y: int }, to: { x: int, y: int } }` | mestre |
| `fog.manual.fill` | 25   | `{ mapId: string, mode: "cover" \| "reveal" }` | mestre |
| `fog.config`      | 25   | `{ mapId: string, autoEnabled?: boolean, visionFeet?: int (5..300), rememberExplored?: boolean }` (ao menos um campo além de `mapId`) | mestre |
| `fog.memory.clear` | 25  | `{ mapId: string, playerId?: string }` | mestre |
| `token.vision`    | 25   | `{ tokenId: string, visionFeet: int (5..300) \| null }` | mestre |
| `token.hidden`    | 36   | `{ tokenId: string, hidden: boolean }` | mestre |
| `token.dead`      | 36   | `{ tokenId: string, dead: boolean }` | mestre |
| `wall.add`        | 43   | `{ mapId: string, walls: WallSegmentInput[] (1..200) }` | mestre |
| `wall.update`     | 43   | `{ mapId: string, wallId: string, x1?: number, y1?: number, x2?: number, y2?: number, kind?: WallKind, open?: boolean, locked?: boolean, layer?: "surface" \| "interior", heightFeet?: number \| null }` (ao menos um campo além dos ids) | mestre |
| `wall.remove`     | 43   | `{ mapId: string, wallIds: string[] (1..200) }` | mestre |
| `wall.replace`    | 43   | `{ mapId: string, scope: "all" \| "baked_3d" \| "manual", walls: WallSegmentInput[] (0..2000) }` | mestre |
| `door.toggle`     | 43   | `{ mapId: string, wallId: string }` | mestre; jogador com token a até 2 células (10 ft) em porta destrancada |
| `lighting.config` | 44   | `{ mapId: string, environment?: "exterior" \| "interior", timeOfDay?: "day" \| "dawn" \| "dusk" \| "twilight" \| "night", ambientOverride?: "bright" \| "dim" \| "darkness" \| null }` (ao menos um campo além de `mapId`) | mestre |
| `light.add`       | 44   | `{ mapId: string, light: NewMapLightSource }` | mestre; jogador nos próprios tokens ou no mapa |
| `light.update`    | 44   | `{ mapId: string, lightId: string, name?, enabled?, brightFeet?, dimFeet?, darknessFeet?, spellLevel?, angleDeg?, directionDeg?, color?, flicker?, layer?, elevationFeet?, attach? }` (ao menos um campo além dos ids) | mestre; criador ou controlador do token ligado |
| `light.toggle`    | 44   | `{ mapId: string, lightId: string }` | mestre; criador ou controlador do token ligado |
| `light.remove`    | 44   | `{ mapId: string, lightId: string }` | mestre; criador ou controlador do token ligado |
| `map_prop_light.set` | 44 | `{ mapId: string, propLightId: string, state: "on" \| "off" \| "removed" }` | mestre; jogador com token a até 2 células (10 ft) da fonte do mapa |

- **Coordenadas** em unidades lógicas de mundo (`1 célula = 5 ft = 100 unidades`), nunca pixels. `position` é o canto superior esquerdo do token, e o token inteiro precisa caber no mapa: `x + lado ≤ largura × 100` e `y + lado ≤ altura × 100`, em que `lado` é o espaço do tamanho da criatura em unidades (SRD 5.2.1 p. 14: Tiny 50, Small e Medium 100, Large 200, Huge 300, Gargantuan 400; `spaceSquares` do motor). Fora disso, o Host recusa com `rule_violation`.
- **`dice.roll`:** o cliente manda só a fórmula, no formato de dados do motor (ex.: `2d6+3`, `1d20+1d4-1`), com até 100 caracteres e até 100 dados. O Host rola com o RNG do motor e publica o resultado no log via `StatePatch`.
- **`map.create`:** `width` e `height` em células. O Host gera o `id`. O primeiro mapa criado fica ativo. `background`, quando vem, precisa ser um asset que o Host tem (senão, `rule_violation`). `cellPx`, quando vem, informa quantos pixels da imagem de fundo equivalem a 1 célula do grid (para desenhar a imagem na escala exata, sem esticar) e exige `background` (senão, `rule_violation`). `scene3d`, quando vem, é o SHA-256 do documento JSON de um mapa 3D (precisa existir no Host, e não pode vir junto com `background` nem `cellPx`).
- **`map.update`:** atualiza metadados (`name`, `width`, `height`) e/ou o documento 3D (`scene3d`) de um mapa existente. `scene3d`, quando vem, precisa existir no Host e só vale em mapas 3D (sem `background`).
- **`token.create`:** `size` é o tamanho da criatura (`tiny` … `gargantuan`). `monsterId` é o id do monstro no compêndio: quando vem, o Host confere que ele existe. `ownerIds` são os `playerId` que podem mover o token. `image`, quando vem, precisa ser um asset que o Host tem (senão, `rule_violation`). O Host gera o `id`.
- **Ids gerados pelo Host** (mapas, tokens, entradas do chat) são UUID.
- **`token.move`:** o mestre move qualquer token; o jogador, só os tokens em que está em `ownerIds`. Para jogadores, o Host recusa com `rule_violation` se o deslocamento do centro do token cruzar uma parede (`wall`), janela (`window`) ou porta fechada (`door` com `open: false`) na mesma camada; o mestre sempre ignora colisão de movimento.
- **`token.update`:** altera `rotation` (graus, 0–359) e/ou `elevation` (pés, −1000..1000) de um token; mesma permissão de `token.move`.
- **`token.target`** (nota 0122, versão 80): define a lista completa de tokens mirados pelo jogador que enviou o `Intent` (`targets[playerId]`). Lista vazia limpa os alvos do jogador. Todo `tokenId` deve existir na mesa (e, para jogadores, não pode ser um token oculto); remover um token limpa-o das listas de alvos de todos os jogadores. Na visão dos jogadores (seção 2.12), `targets` inclui apenas tokens visíveis.
- **Ataques no turno** (nota 0104, versão 65): no `attack.make` de um personagem, `use` diz de onde vem o ataque: `attack` (padrão; a ação Attack), `light` (o ataque extra da propriedade Light: só com arma Light, e o dano sem o modificador positivo, a menos que a ficha tenha Two-Weapon Fighting) ou `other` (reação, característica). No combate, na vez do personagem, o Host conta os da ação Attack em `combat.turnAttacks` (o personagem, a rodada, o token da vez, os ataques, as ações e se já fez o da Light; um turno novo começa do zero) e anota "Ação Attack: ataque N de M" no `attack_roll`, com M = ataques por ação (Extra Attack; Thirsting Blade na arma do pacto) vezes as ações. Passar do limite ou repetir o da Light só vira lembrete, sem recusa. O segundo ataque do Cleave e o ataque que esperou a inspiração não contam de novo. Uma característica com a parte `extra_action` (Action Surge) soma uma ação. `damageType` troca o tipo do dano do ataque por um dos `damageTypes` dele na ficha (a arma do pacto; o Ataque Desarmado com Empowered Strikes, nota 0105; outro, `rule_violation`); num monstro, `use`, `damageType` e `mastery` são recusados. `inventory.update` com `pact: true` vincula a arma corpo a corpo ao pacto (sem o Pacto da Lâmina ou arma à distância, `rule_violation`) e desfaz o vínculo anterior; `pact: false` desfaz.
- **Usos limitados de monstros** (nota 0064, versão 30): `attack.make` e `save.force` com uma ação limitada gastam um uso, e sem usos são recusados com `rule_violation`. `monster.use` gasta ou recupera à mão (ações só de texto, traços); `monster.rest` recupera tudo; `monster.lair` diz se o monstro está no covil (alguns limites são maiores). No início do turno de um monstro com PV, o Host rola 1d6 para cada recarga gasta e registra `recharge_roll`.
- **As reações e o resto dos ataques** (nota 0106, versão 67): um `feature.use` com `onHit.secondTarget` leva `targetTokenId`, a outra criatura, a até `within` ft do alvo do ataque (mais longe, ou a mesma, `rule_violation`); com `onHit.miss`, vale num ataque que errou; com `onHit.markedBy`, só se o alvo do ataque tem a marca da magia de quem usa. A parte `weapon_attack` faz o ataque com a arma do ataque de origem depois do uso (`use: other`). Quem acerta um personagem com `hit_defense` no combate ganha o efeito `defended` até o fim do turno da vez: Desvantagem nos ataques seguintes contra ele, sem se gastar. Os ataques de quem tem `ignore_resistance` tiram a Resistência do alvo a esses tipos, com nota.
- **O que muda um ataque** (nota 0105, versão 66): `mastery` troca a maestria da arma por uma da `masterySwap` da ficha, só neste ataque (Tactical Master; sem arma de maestria que o personagem usa, ou fora da lista, `rule_violation`), com a nota no `attack_roll`. Um dano extra com `forgoAdvantage` (Brutal Strike) só com o estado de `requiresUse` ativo (o Reckless Attack), tira toda Vantagem do ataque e é recusado com Desvantagem. O Host põe a Vantagem do `attack_advantage` da ficha (a marca da magia do personagem no alvo; o alvo Agarrado pelo token dele) e dos efeitos temporários `studied` e `steady`, e soma +5 do `sundering` no ataque de outra criatura; esses três se gastam no ataque. O erro com Studied Attacks cria o `studied`. O `staggering` dá Desvantagem na próxima salvaguarda forçada do alvo e se gasta nela. Com o uso próprio `hit` (Peerless Aim), o `attack.resolve` faz o ataque que esperava acertar, sem crítico; numa rolagem solta (`inspiration.use`) ou numa salvaguarda, `rule_violation`. Os recursos com recarga `turn_start` voltam no início do turno do personagem no combate.
- **Condições das ações de monstro** (nota 0065, versão 31): no acerto do `attack.make` e na falha do `save.force`, as condições do bloco (`imposes`) entram direto no alvo, até o tamanho máximo e com a duração por turno, se o monstro (ou o alvo) está no combate. As condições que duram com outra (Impedido enquanto Agarrado) levam `with` e saem junto com ela, por qualquer motivo. As notas vão na entrada do ataque ou da salvaguarda, e cada condição registra `condition_changed`. As que o bloco não impõe direto continuam com os botões da falha.
- **`attack.multi`** (nota 0066, versão 32): o Multiattack do bloco do monstro. `option` é a opção do texto, e os `steps` precisam caber nela (podem ser menos), contando as trocas; senão, `rule_violation`. Cada passo é resolvido como `attack.make` (um alvo) ou `save.force` (alvos distintos, sem Vantagem declarada), na ordem, a partir do estado que o anterior deixou. Tudo vai numa mudança só: se um passo é recusado, nada acontece.
- **`monster.cast`** (nota 0067, versão 33): conjura uma magia do bloco do monstro, no círculo que o bloco diz ou no da magia, com a CD e o bônus do bloco (faltando um, vem do outro: CD = 8 + bônus). Gasta o uso por dia (`spell_<id>` em `uses.spent`; sem usos, `rule_violation`) e publica `spell_cast` com `tokenId` no lugar de `characterId`. `spell.effect` vale igual, para o mestre e os donos do token. As ligações de magia (`spell`) levam `tokenId` em vez de `characterId`. Com `actionId` (nota 0096, versão 58), a magia vem de uma ação de texto do bloco com `casts` (Frightful Presence, Divine Aid): o atributo e a CD são os da ação ou, sem eles, os do Spellcasting do bloco, e o uso gasto é o da ação (recarga, lendária, por dia); a nota "Por <ação>" vai no `spell_cast`. Uma magia que só vem de uma ação exige o `actionId`.
- **Áreas das características** (nota 0114, versão 73): `template.place` com `source: { characterId, featureId }` põe a `area` do uso de característica (Nature's Sanctuary), que dura até alguém tirar; posicionar de novo move. Quem é do lado dos jogadores e está dentro, pela posição atual, ganha as Resistências da ficha de quem usou que vêm da fonte `areaAllies.resistancesFrom` (no dano proposto) e o lembrete `areaAllies.reminder` nos ataques contra ele. As auras dos personagens (`ally_aura`) valem nos aliados dentro da Emanação pela posição atual, com o dono vivo e sem estar Incapacitado: a ficha que o Host calcula para o aliado ganha os efeitos (o bônus nas salvaguardas, as imunidades), e um monstro do lado dos jogadores ganha o bônus nas salvaguardas que o Host rola. Com `enemyTurnStart` (Holy Nimbus), um inimigo que começa o turno na Emanação sofre o dano, como proposta (`trait_damage` com o dono como origem). O `feature.use` aceita `targetTokenId` junto de `targetTokenIds` quando uma parte `heal` tem `chosen`: a cura vai nessa criatura (Land's Aid).
- **Gabaritos de área** (nota 0099, versão 60): `template.place` põe em `templates` a área da parte de uma magia estruturada (`source.entryId`, o `spell_cast` com `effect.area`) ou da ação de salvaguarda de um monstro com `area` (`source.tokenId` e `actionId`); sem `source`, a `area` informada (o mestre marca uma área livre). `at` é o ponto em quadrados (o centro da Esfera e do Cilindro, o canto do Cubo, ou para onde o Cone e a Linha apontam); o Cone, a Linha, a Emanação e o Cubo `self` partem de `fromTokenId` (sem ele, o token de quem conjurou no mapa; sem token, `rule_violation`). O Host calcula com o motor (`rules-engine/areas`) os tokens vivos do mapa com alguma célula dentro e guarda em `targets`; um gabarito novo da mesma origem troca o anterior. `lasting` vem da duração da magia (não instantânea) ou da área livre; a ação do monstro não dura. Com `templateId`, `spell.effect` e `save.force` tiram o gabarito depois de resolver, se não dura; `template.remove` o tira à mão. Um jogador recebe em `targets` só os tokens que vê. Desde a nota 0102 (versão 63), a origem também pode ser um item do inventário (`characterId`, `instanceId`) cujo uso tem `area` (Horn of Blasting), e `item.use` aceita `templateId`; um uso com `charges` gasta as cargas do item (sem cargas, `rule_violation`). O mestre marca efeitos de cena com uma área livre (sem origem), que dura até alguém tirar. Um item sem cargas conjura pelo `item.cast` as magias que custam 0 (Wind Fan).
- **Efeitos diretos das ações de monstro** (nota 0097, versão 59): `monster.act` usa uma ação de texto do bloco com `boost` ou `swallow`. Morto, Incapacitado ou sem usos (o `limit` da ação) é `rule_violation`. No `boost`, o alvo é `targetTokenId` (sem ele, o próprio monstro), conferido contra `target` (`self`, `other`, `self_or_other`) e `range` (pelo mapa). O Host rola `tempHp` e dá os PV temporários ao alvo (o Swarm não ganha), põe `effects` no alvo até o início ou o fim (`until`) do próximo turno do monstro (só com ele no combate), impõe `conditions` com `by`, cura o monstro com `selfHeal` e, com `then`, usa a ação seguinte (ataque ou salvaguarda) contra o alvo, em sequência. Publica `monster_action`. No `swallow` sem salvaguarda (o sapo), o alvo precisa estar Agarrado pelo monstro (com `by` dele, ou sem `by`) e caber em `maxSize`, e o monstro tem até `capacity` engolidos; o alvo sai de Agarrado e recebe as condições com `by` e `swallowed: true`. O `save.force` de uma ação de salvaguarda com `swallow` confere o mesmo antes de rolar e engole na falha (as condições com `fromSave`). No início ou no fim (`digest.at`) de cada turno do monstro, o dano da digestão vai em quem ele engoliu, numa `trait_damage` (com `more` quando há mais de um tipo) e nas propostas.
- **Concentração dos monstros** (nota 0068, versão 34): `monster.cast` de uma magia com Concentração põe `concentration` no token e encerra a anterior; Incapacitado, é recusado. Dano no token (`hp.change` ou `damage.apply`) força a salvaguarda de Constituição do bloco (`concentration_save` com `tokenId`); a falha, 0 PV, Incapacitado, `concentration.end` ou remover o token encerram, e o que a magia mantinha sai. No `attack.multi`, um passo pode ser uma magia do bloco (`spell_<id>`), sem alvos: ela vai ao chat.
- **Ações lendárias** (nota 0069, versão 35): usar uma ação lendária (`save.force`, `monster.use` ou `attack.multi` com o `actionId` dela) gasta um uso por rodada (`legendary_actions` em `uses.spent`). No início do turno do monstro com PV voltam esses usos e os das ações que só valem uma vez até o turno dele.
- **Resistência Lendária** (nota 0069, versão 35): a falha de um token com o traço e usos disponíveis (`save.force`, salvaguarda de magia ou de Concentração) cria uma entrada em `pendingSaves` em vez de impor as consequências; o dano ainda não é proposta. `save.resolve` decide: com a resistência, gasta o uso e vale o dano do sucesso; sem, entram o dano da falha, as condições e os efeitos (os de magia, só se ela ainda está ativa). Registra `legendary_resistance`. Remover o token descarta as falhas dele. O Topple não espera: aplicar Caído já é manual.
- **Paredes, portas e janelas** (notas 0081 e 0110): segmentos em coordenadas do grid (`0..width`, `0..height`) guardados em `maps[id].walls` (até 2000).
  - `wall.add` / `wall.update` / `wall.remove` / `wall.replace`: exclusivos do mestre. `WallKind` suporta `wall`, `door`, `secret_door`, `window`, `terrain_wall`, `invisible_wall`, `ethereal_wall` e `one_way` (os quatro extras desde a versão 69, nota 0110). Em mapas 3D criados ou atualizados (`map.create` / `map.update` com `scene3d`), o Host extrai automaticamente segmentos `source: "baked_3d"` usando a rotação 3D real (YXZ + `flipX`), o eixo principal e as dimensões reais dos modelos (preservando os `manual` numa atualização). Na visão e nos patches dos jogadores, `secret_door` fechada é mascarada como `wall`.
  - `door.toggle`: alterna `open` numa `door` ou `secret_door`. O mestre alterna qualquer porta; um jogador pode alternar portas destrancadas (`locked: false`) se controlar algum token no mapa a até `2` células (10 ft) do segmento (mas não pode abrir uma `secret_door` enquanto estiver fechada).
- **Iluminação dinâmica e tochas do mapa** (nota 0081):
  - `lighting.config`: exclusivo do mestre; define `environment` (`exterior`/`interior`), `timeOfDay` e `ambientOverride` opcional.
  - `light.add` / `update` / `toggle` / `remove`: criam e controlam fontes de luz ou zonas de `darkness` em tempo de execução (`attach: { kind: "point", x, y }` ou `{ kind: "token", tokenId }`). Remover um token (`token.remove`) remove luzes presas a ele; encerrar a Concentração remove luzes/escuridão ligadas àquela magia (`spell: { characterId, spellId }`).
  - `map_prop_light.set`: liga (`"on"`, limpa override), apaga (`"off"`) ou remove (`"removed"`) tochas/braseiros já existentes no `scene3d` sem editar o JSON imutável do mapa.
- **`token.create`:** os `ownerIds` precisam ser jogadores que já entraram na sessão (estão em `players`).
- **`session.resync`:** responde `applied` com o `rev` atual, seguido de um `StateSnapshot` só para quem pediu.
- **Personagens** (nota 0029): o personagem guarda só as escolhas de construção; a ficha é calculada pelo motor em cada app (o cálculo é determinístico). `BaseScores` e `BuildStep` são os schemas do motor (`rules-engine/schemas`), e o Host confere só a estrutura: a construção pode ficar incompleta enquanto o jogador monta o personagem.
  - **`character.create`:** cria um rascunho sem atributos (`baseScores: null`) nem passos. O dono é quem pediu; o mestre pode passar `ownerId` de um jogador que já está em `players` (senão, `rule_violation`). O Host gera o `id`.
  - **`character.update`:** troca os campos enviados. `baseScores` com `method: "manual"` só o mestre (senão, `not_allowed`). Com `method: "rolled"`, os seis valores precisam ser exatamente os de `rolledScores`, em qualquer ordem (senão, `rule_violation`). Em `steps`, o Host descarta as seleções que nenhuma escolha usa mais (ex.: as de dentro de uma opção desfeita; `pruneSelections` do motor, nota 0030) antes de gravar. Em `portrait`, um hash SHA-256 precisa existir no `AssetStore` do Host (ou `null` para remover) e atualiza também o campo `image` de todos os tokens ligados a esse personagem.
  - **`character.roll_scores`:** o Host rola 4d6 seis vezes, descartando o menor dado de cada (SRD 5.2.1 p. 20), grava os seis totais em `rolledScores` e publica uma entrada `ability_roll` no chat. O dono rola só se `rolledScores` for `null` (senão, `not_allowed`); o mestre pode mandar rolar de novo, e então uma distribuição `rolled` salva volta a `null`.
- **Inventário** (nota 0032): estado separado das escolhas, dentro do personagem. Todo item vem do compêndio por id.
  - **`inventory.add`:** o motor confere o item, a variante e o item base (`inventoryEntryProblems`); um problema vira `rule_violation`. Se já houver uma entrada igual (mesmo item, variante e item base) que não está equipada nem sintonizada, ela só ganha quantidade; senão entra uma entrada nova, com `instanceId` gerado pelo Host. No máximo 500 entradas e 9999 unidades por entrada.
  - **`inventory.remove`:** tira `quantity` unidades; sem `quantity`, ou com `quantity` maior ou igual à da entrada, remove a entrada.
  - **`inventory.update`:** muda `equipped`, `attuned` ou `quantity`. Regras que dependem da ficha (uma armadura e um escudo por vez, limite e restrições de sintonização) não bloqueiam: a ficha calculada aponta o problema e o mestre decide.
  - **`item.use`** (nota 0074, versão 38): usa um item com `use` (poção, frasco, pó). `self` põe o próprio personagem entre os alvos, com ou sem token no mapa; pelo menos um alvo, e só um se o item é de um alvo. `option` é obrigatória quando o item tem opções (Potion of Resistance). Um item sem uso, ou com dano contra quem não tem token, `rule_violation`; a recusa não gasta nada.
    - **Itens na ficha e na defesa** (nota 0116, versão 74): a parte `buff` com `weapon` exige `weaponId`, uma arma corpo a corpo do único personagem alvo (não mágica e com o tipo de dano pedido, se a parte diz); os efeitos ficam num ajuste ligado à arma (Oil of Sharpness). A parte `recover_slot` recupera o maior espaço de magia gasto de quem usa até `maxLevel` (o de Pacto, se for o maior; Pearl of Power); sem nenhum, `rule_violation`. Num ataque, o Host soma a CA do `defense_against` do alvo contra o alcance e a Resistência dele, e o Acerto Crítico contra quem tem `crit_immunity` vira acerto normal. O `inspiration.save` aceita o uso próprio pago com as cargas de um item (gasta as cargas, com a entrada `item_charges`) e o `succeed`, que faz a salvaguarda passar.
    - **Itens no ataque e nas reações** (nota 0117, versão 75): com `maxCharges` no uso, `charges` escolhe quantas cargas gastar, de `charges` do uso até `maxCharges` (fora disso, ou num uso sem a escolha, `rule_violation`). A parte `attack` faz uma jogada de ataque de quem usa contra cada alvo, com o bônus do item ou a soma do modificador e da proficiência, contra a CA do alvo (com o `defense_against` dele); no acerto, o dano (vezes as cargas, com `perCharge`) vira proposta e as condições entram direto. Publica `attack_roll` com o nome do item, o alcance e, com `perCharge`, a nota das cargas. Alvo maior que `maxSize`, `rule_violation`. No ataque com arma, o dano extra com `onHitSave` faz o alvo rolar a salvaguarda depois do acerto (um `feature_used` com a falha nas notas e a `save_roll`), e o com `marked` só entra contra o alvo que quem ataca marcou. O `damage.react` confere o `attackRange` e o `weaponOnly` da reação pelo `attack_roll` da proposta (o alcance e se tem `spellOf`).
    - Publica `item_used` (personagem, item, unidades que restam, duração e o texto), tira uma unidade do inventário e resolve cada parte: cura, condições e efeitos entram direto (`spell_applied`), o dano vira proposta (`spell_damage` ou `save_roll`). O `spellOf` dessas entradas aponta para o `item_used`.
    - Os efeitos viram ajuste ligado ao item (`spell` com o id do item no `spellId`): o mesmo item não se acumula, e o dono do personagem pode tirá-lo com `adjustment.remove`.
    - Condições da falha de um alvo com Resistência Lendária esperam o mestre (`pendingSaves` com `item`).
  - **`feature.use`** (nota 0078, versão 42): usa uma característica de `featureUses` da ficha (`docs/effects-spec.md`, 3.30). Gasta o recurso e aplica as partes: cura, condições e efeitos direto. Sem `targetTokenId`, age em quem usa. Numa reserva (Lay On Hands), `amount` e `conditions` dizem o que gastar; em outras, são `rule_violation`. `weaponId` é a arma de Sacred Weapon.
    - Publica `feature_used`; o que ela faz vem em `spell_applied` e `condition_changed`, com `spellOf` apontando para ela.
    - **Descanso, Inspiração Heroica e cura** (nota 0112, versão 71): a parte `split_heal` exige `amounts`, a cura de cada alvo de `targetTokenIds` na ordem, somando até o total; com `bloodied`, só em quem está Sangrando, e com `upToHalf`, sem passar da metade dos PV máximos; senão, ou com `amounts` numa característica sem ela, `rule_violation`. Cada alvo curado gera um `spell_applied`. A parte `mark` com `many` troca as marcas dessa característica pelos alvos do uso. Com o efeito `zero_hp_ward`, quem tem a marca de um personagem e cai a 0 PV sem morrer (o personagem pelo dano; o token de monstro pelo dano de uma proposta aplicada, como os traços dos monstros) fica com os PV do efeito; o uso de quem protege é gasto e vai num `feature_used` dele. No fim de um descanso, o `rest_recovery` da ficha tira Exaustão ou dá a Inspiração Heroica, com nota no `rest`.
    - **Recursos convertidos** (nota 0111, versão 70): com `slotCost`, `slot` é o espaço que paga (gasto junto, entre os círculos permitidos; sem ele, ou sem `slotCost`, `rule_violation`). `whenEmpty` recusa enquanto restar uso desse recurso; `oncePerTurn` recusa o segundo uso no turno, no combate. Um uso que só recupera usos (`regain`) é recusado quando não há nada gasto. As partes `spend` (gasta usos de outro recurso), `create_slot` (cria um espaço, que some no descanso longo; com `perUse`, `amount` é quantos usos do recurso converter, e o círculo é `amount` vezes `levels`, até o 9º) e `recover_slots` (os da Magia de Pacto, a metade arredondada para cima ou todos; ou os círculos de `slots`, um por espaço, somando até `levels` e nenhum acima de `maxSlotLevel`) mudam `resourcesSpent` e `spellSlotsSpent` do personagem, com as notas no `feature_used`. Sem o que gastar ou recuperar, `rule_violation`.
    - Com `targets: "many"` (nota 0082, versão 47), os alvos vêm em `targetTokenIds` (distintos, até `maxTargets`); `targetTokenId` é `rule_violation`, e o contrário também. `damageType` é obrigatório quando uma parte deixa escolher o tipo, e só um deles.
    - Uma parte `save` rola as salvaguardas como `save.force` (`save_roll` com `spellOf` apontando para o `feature_used`): o dano vira proposta, as condições da falha entram direto (com Resistência Lendária, esperam em `pendingSaves` com `item`), e os alvos fora de `onlyTypes` ficam de fora, com nota. `fail_damage` publica `spell_damage` com uma proposta para cada um que falhou.
    - **No acerto** (nota 0083, versão 48): uma característica com `onHit` exige `entryId`, um `attack_roll` do personagem que acertou, e o alvo é o do ataque (`targetTokenId` e `targetTokenIds` são `rule_violation`). O Host confere o ataque (`attacks`), o dano extra (`rider`), uma por ataque e grupo (pelos `feature_used` com `attackOf`), e no combate `oncePerTurn` e `afterUse` pelos usos do turno em `combat.usedRiders`, onde todo uso de característica no combate é anotado. Fora do combate, `afterUse` vira nota. Sem `onHit`, `entryId` é `rule_violation`. O `feature_used` guarda `featureId` e `attackOf`.
    - O sucesso com `successEffect: "stunning"` cria o efeito temporário `stunning` no combate (`timed_effect`), que dá Vantagem ao próximo ataque de qualquer um contra o alvo e se gasta nele; sem combate, vira nota.
    - O **Ataque Desarmado** é um ataque da ficha com `instanceId: "unarmed"`: `attack.make` e `roll.damage` o aceitam como qualquer arma equipada, sem maestria.
    - **Marcas** (nota 0085, versão 49): uma parte `mark` guarda o alvo em `marks` do personagem, um por marca (marcar outro substitui). Uma característica com `marked` age no marcado: `targetTokenId` e `targetTokenIds` são `rule_violation`, assim como não haver marca ou o token não estar mais no mapa; depois do uso, a marca sai.
    - Uma parte `save` com `maxSize` deixa de fora, com nota, os alvos maiores; com `until: "target_turn_end"`, as condições duram até o fim do próximo turno do alvo (com um alvo só, no combate; senão, nota).
    - Condições com `endsOnDamage` saem quando o alvo sofre dano (`hp.change` ou `damage.apply`), com `condition_changed` e a nota "Sofreu dano"; o dano de uma entrada ligada ao mesmo `feature_used` não conta.
    - Uma parte `inspire` (Bardic Inspiration, nota 0079, versão 45) põe o dado em `inspiration` do personagem do token alvo: outro personagem, vivo, sem dado guardado; senão, `rule_violation` sem gastar.
    - Um estado (Rage) vira ajuste com `feature` (`id`, `endsOn`, `noSpells`). O dono o encerra com `adjustment.remove`; o Host, ao mudar o estado, encerra os que acabaram (`spell_effect_ended` com `reason: "broken"`). Com `noSpells`, conjurar e se concentrar são `rule_violation`.
  - **Dados de inspiração** (nota 0079, versão 45): o personagem guarda um dado em `inspiration` (Bardic Inspiration) e a ficha lista os usos próprios em `selfInspirations` (Peerless Skill, `docs/effects-spec.md` 3.33). Os dois se somam depois de ver a rolagem; o Host rola o dado.
    - **`inspiration.use`:** soma o dado a uma `d20_roll` do personagem (uma vez por rolagem). Sem `selfId`, o guardado, que sai; com `selfId`, o uso próprio que vale nesse tipo de rolagem (`check`, `attack`, `save`), gastando um uso do recurso. No ataque, o 20 natural é `rule_violation`, e o 1 natural também, menos com um uso que muda o d20. Publica `inspiration_roll` com o total novo; quem julga o resultado é a mesa.
    - **Inspiração Heroica** (nota 0112, versão 71): `heroic.set` (só o mestre) dá ou tira, com uma `message` no chat. Quem tem usa como um uso próprio de rolar de novo, com `selfId: "heroic_inspiration"` no `inspiration.use`, no `attack.resolve` e no `inspiration.save`; a Inspiração sai do personagem. Ela também faz esperar o ataque que errou e a salvaguarda que falhou, como os outros usos próprios.
    - **Usos que mudam o d20** (nota 0087, versão 51): com `use: "reroll"` (Indomitable), o Host rola o d20 de novo no mesmo modo, mantém os outros modificadores e soma o bônus; com `use: "twenty"` (Stroke of Luck), o d20 passa a valer 20, sem os efeitos do 20 natural. O `inspiration_roll` leva `effect` (`reroll`, com o novo d20 em `value`, ou `twenty`). Eles também fazem esperar o ataque com 1 natural e a Salvaguarda contra a Morte com 1 natural; aceita, ela conta duas falhas. Um recurso por rolagem.
    - **Ataque que espera:** um `attack.make` público de personagem, contra um token não oculto, que erra com um dado guardado ou um uso próprio à mão que mude o resultado (o 1 natural, só um uso que muda o d20) não publica `attack_roll`: entra em `pendingAttacks` com o d20 rolado. `attack.resolve` decide: com `inspiration`, o Host rola o dado e soma; depois o ataque segue com o mesmo d20 (acerto, dano, maestria, efeitos de combate) e publica `attack_roll` com o dado nas notas. Sem `inspiration`, o erro vale. Um uso próprio com `keepOnFailure` que continua errando não é gasto. Remover o alvo ou o personagem descarta a espera; o Cleave de um ataque esperando conta como usado.
    - **Salvaguarda que espera** (nota 0080, versão 46): a falha de um personagem com um dado à mão (o 1 natural da Salvaguarda contra a Morte e a falha automática não esperam) entra em `pendingInspirations` com a CD e o d20. Vale para `save.force` e as salvaguardas de magia e de item públicas, contra tokens visíveis (as consequências ficam como na Resistência Lendária: o dano ainda não é proposta), para a salvaguarda de Concentração (`concentration_save` publicado; a magia continua até decidir) e para a Salvaguarda contra a Morte (o `death_save` só é publicado ao decidir). `inspiration.save` decide: com `inspiration`, o Host rola o dado e soma; contra a CD, vale o sucesso ou a falha (`inspiration_roll` com `success`, menos na morte, que leva o dado nas notas do `death_save`). Sem `inspiration`, a falha vale. Remover o personagem ou o token alvo descarta a espera.
    - **`inspiration.discard`:** tira o dado guardado (`spell_effect_ended` com `reason: "removed"`). O fim de qualquer descanso (`rest.finish`) tira os dados de todos, com nota no `rest`.
  - **Pergaminhos** (nota 0076, versão 40): a entrada guarda a magia em `spellId`, exigida em `inventory.add` e do círculo da variante (em outros itens, recusada).
    - **`item.read`:** conjura a magia e consome uma unidade, com a CD e o bônus de ataque do pergaminho (`spell_cast` com `using: { item }`). Fora da lista das classes do personagem, `rule_violation`, sem gastar (o mestre passa por cima, com nota). De círculo acima do que o personagem conjura, o Host rola o teste do atributo, CD 10 + círculo, e publica `scroll_check`; na falha o pergaminho se perde e nada é conjurado.
  - **Cargas de itens** (nota 0075, versão 39): cada entrada do inventário guarda `chargesSpent` (ausente, nenhuma). Itens com cargas nunca se juntam numa entrada só.
    - **`item.cast`:** conjura a magia do item com `charges` (padrão: o custo da magia; cada carga a mais sobe um círculo, até o limite do item). Exige sintonizar e equipar quando o item pede (o mestre passa por cima, com nota) e treinamento na armadura vestida. Publica `spell_cast` com `using: { item }` e a CD do item ou a de quem o segura (quem não conjura: +0 e 8 + proficiência). A Concentração vale como em qualquer magia, e `spell.effect` usa as partes.
    - **Itens que conjuram** (nota 0115): o `attackBonus` do item substitui o de quem o segura (Circlet of Blasting: +5), como a `saveDc`. Uma magia com `noConcentration` não pede Concentração (`concentration: false` no `spell_cast`, com nota). Num item consumível (poção), conjurar gasta uma unidade, com nota, e não exige poder conjurar agora (armadura sem treinamento, Rage). Um item sem cargas conjura as magias que custam 0 (à vontade).
    - **`item.charges`:** gasta ou devolve cargas à mão, com o registro `item_charges`.
    - **Última carga**, por qualquer um dos dois: o Host rola o d20 do item e registra `item_charges` com `last` ou `destroyed` (que tira a unidade do inventário).
    - **`items.dawn`:** os itens de todos os personagens recuperam cargas, rolados pelo Host, com o registro `dawn`. O descanso longo não recarrega.
  - **`inventory.currency`:** troca as moedas pelos valores enviados.
- **Ajustes do mestre** (nota 0033): bênçãos, maldições e itens caseiros como camada de efeitos por cima da ficha. `effects` são efeitos do catálogo fechado (`docs/effects-spec.md`, `EffectSchema` do motor); fora dele, a mensagem é inválida. O Host gera o `id` do ajuste. No máximo 50 ajustes por personagem. Todos veem os ajustes.
- **Pontos de vida** (nota 0034): o estado guarda o dano sofrido e os PV temporários; os PV atuais são o máximo menos o dano. O máximo do personagem vem da ficha calculada; o do token fica no próprio token.
  - **`token.create`:** um token que não é de personagem ganha PV próprios com `hpMax`, ou, sem ele, com a média do bloco de estatísticas do monstro (`monsterId`). Sem nenhum dos dois, o token fica sem PV (`hp: null`).
  - **`hp.change`:** as regras são do motor (`applyHitPointChange`, SRD 5.2.1 p. 17–18): o dano tira primeiro dos PV temporários e não deixa os PV abaixo de 0; a cura não passa do máximo e não restaura PV temporários; `temp` substitui os PV temporários (eles não se acumulam). `max` só vale em tokens: define os PV máximos (ex.: rolados) e mantém o dano dentro do máximo novo. Personagem sem ficha (sem atributos) ou token sem PV recusam com `rule_violation`.
- **Rolagens da ficha** (nota 0035): o Host calcula a ficha com o motor e rola com o RNG dele; o cliente só diz o que rolar.
  - **`SheetRollTarget`:** `{ kind: "skill", skill }`, `{ kind: "save", ability }`, `{ kind: "initiative" }`, `{ kind: "death_save" }` ou `{ kind: "attack", instanceId }` (uma arma equipada da ficha).
  - **`roll.d20`:** modificador, Vantagem/Desvantagem e regras do d20 (Halfling Luck, Reliable Talent…) vêm da ficha. `advantage`/`disadvantage` declaram uma circunstância que a ficha não sabe; elas se somam às da ficha e uma Vantagem e uma Desvantagem quaisquer se anulam. O resultado entra no chat como `d20_roll`. Crítico e falha crítica só em ataques. Alvo fora da ficha (arma não equipada) ou personagem sem ficha recusam com `rule_violation`.
  - **`roll.damage`:** dano da arma equipada `instanceId`, com o bônus da ficha, o dano extra (Radiant Strikes) e o mínimo por dado (Great Weapon Fighting). `critical` rola os dados duas vezes; `versatile` usa o dado com as duas mãos. O resultado entra no chat como `damage_roll`.
- **Ataque contra um alvo** (nota 0036): o Host rola contra a CA do alvo e propõe o dano; os PV só mudam quando o mestre aplica.
  - **`attack.make`:** o atacante é uma arma equipada da ficha (como em `roll.d20`) ou uma ação de ataque do bloco do monstro do token (`actionId`; bônus de ataque e dano publicados). O alvo é um token: CA e defesas da ficha do personagem ligado, ou do bloco do monstro; um token sem nenhum dos dois recusa com `rule_violation`. O 20 natural sempre acerta (crítico) e o 1 natural sempre erra; no acerto, o dano é rolado (dados dobrados no crítico) e passa pelas defesas do alvo (imunidade, reduções, Resistência, Vulnerabilidade). O resultado entra no chat como `attack_roll`; com dano, o Host cria uma proposta em `proposals`.
  - **`damage.apply`:** aplica a proposta nos PV do alvo (as regras de `hp.change`), com `amount` no lugar do valor proposto quando o mestre quiser outro; registra `damage_applied` no chat e remove a proposta. Proposta inexistente (já aplicada ou descartada) recusa com `rule_violation`.
    - **Traços de monstro que reagem ao dano** (nota 0094, versão 56): num token de monstro, `damage_absorption` cura antes, pelo `incoming` das partes da proposta; `zero_hp_save` (Undead Fortitude), ao cair a 0 PV, rola a salvaguarda (`save_roll` com `failure.zeroHp`) e, no sucesso, deixa o token com 1 PV; `on_damage` e o `turn_start_heal` com `suppressedBy` põem efeitos em `spellEffects` até o fim do próximo turno do monstro (só com ele no combate). As notas vão no `damage_applied`. `no_healing` (Swarm) barra as curas que o Host aplica nos tokens (`spell.effect`, características, itens), com nota; o `hp.change` do mestre continua valendo. Um ataque que acerta o monstro com `contact_damage` causa o dano em quem atacou (`trait_damage` com a proposta) e põe os lembretes no `attack_roll`; no início do turno do monstro, a Regeneration cura, o Berserk rola (o estado é um efeito no token, que sai quando o `when` não vale mais) e o Barbed Hide causa o dano em quem ele agarra e em quem o agarra (Agarrado com `by`), tudo num `turn_trigger` e num `trait_damage`.
  - **`damage.dismiss`:** remove a proposta sem mudar os PV.
  - **`damage.react`** (nota 0088, versão 52): usa uma reação ao dano da ficha do personagem alvo (`damageReactions`, `docs/effects-spec.md` 3.38) na proposta, antes de o mestre aplicar. A proposta guarda o dano por tipo depois das defesas (`parts`: `type`, `amount`, `resisted`, `vulnerable`). `attack_hit` só vale se a proposta veio de um `attack_roll` que acertou; `damageTypes`, se o dano tiver um desses tipos. `halve` corta o valor pela metade (para baixo); `roll` rola a redução e tira o total mais o bônus, até 0; `resistance` corta pela metade o tipo escolhido (`damageType`, obrigatório se houver mais de um tipo em que ela muda algo), na ordem do SRD (Resistência antes da Vulnerabilidade), e no combate põe em `combat.effects` um efeito `resistance` com `damageType` até o fim do turno da vez, que vale nas defesas dos danos seguintes do alvo. Um `resource` gasta um uso. O Host troca o valor da proposta, guarda `reaction` (`characterId`, `name`) e publica `damage_reaction`. Com `strikeBack` (nota 0106, versão 67), o alvo do revide é o atacante do `attack_roll` da proposta (outra origem, `rule_violation`), a até `within` ft: `damage` rola o dano nele e publica `spell_damage` com a proposta; `attack` exige `instanceId`, uma arma corpo a corpo da ficha, e faz o `attack.make` com `use: other` depois da reação. `instanceId` sem revide de ataque, `rule_violation`.
    - É `rule_violation`: proposta já com reação, reação fora da ficha, alvo que não é personagem, personagem morto ou Incapacitado, o que não vale nesse dano, sem usos do recurso, `damageType` numa reação que não escolhe tipo.
    - **Na rolagem dos outros** (nota 0090, versão 54): `roll.react` usa um uso de `rollReactions` da ficha (`docs/effects-spec.md` 3.40) numa entrada já resolvida do chat que quem pede vê, no d20 (`roll`: `attack_roll` ou `d20_roll`) ou no dano (`damage`: `attack_roll` e `save_roll` com dano, `spell_damage`, `mastery_damage`, `damage_roll`). Uma vez por entrada e parte. O Host rola os dados, gasta um uso do recurso e, com `reaction`, a Reação (como em `damage.react`). `subtract` (Cutting Words) só subtrai, e no ataque só depois de um acerto; `choose` (Improve Fate) exige `sign`. No ataque, o Host confere o total novo contra a CA atual do alvo (o 20 e o 1 naturais continuam valendo): o acerto que passa a errar tira a proposta pendente; o erro que passa a acertar fica com o mestre, com nota. No dano, cada proposta pendente da entrada perde o valor pelas defesas do alvo (na maior parte, pela metade com Resistência e em dobro com Vulnerabilidade); sem proposta pendente, é `rule_violation` (menos no `damage_roll`, só o total). Na `d20_roll`, só o total novo, e a mesa julga. Publica `roll_reaction`, secreta como a entrada de origem.
    - **Nas salvaguardas forçadas** (nota 0091, versão 55): no d20 de uma `save_roll` (`part: "roll"`), `targetTokenId` escolhe o alvo; uma vez por entrada, parte e alvo. `reroll` (Countercharm) não leva `sign`, só vale depois de uma falha e só contra efeitos que impõem uma das condições de `against`; o Host rola a salvaguarda de novo, com Vantagem, contra a CD, com o modificador atual do alvo e o `against` e o `declared` guardados na entrada. `choose` (Improve Fate) soma ou tira do total atual (o de um dado de inspiração já usado conta); a falha e o sucesso automáticos continuam valendo. É `rule_violation` enquanto a falha espera (`pendingSaves`, `pendingInspirations`) ou depois de uma Resistência Lendária usada. Se o resultado vira: a falha que vira sucesso tira as condições com `fromSave` dessa entrada, os efeitos da magia de `failure.spell` no alvo (`spell_effect_ended` com `removed`) e troca a proposta pendente pelo dano do sucesso; o sucesso que vira falha aplica `failure` como a falha aceita (com Resistência Lendária, entra em `pendingSaves` para o mestre) e troca a proposta pelo dano da falha. O corte de um Cutting Words já usado no dano da entrada vale de novo. Sem proposta pendente (aplicada ou descartada), o dano fica com o mestre, com nota. `roll_reaction` leva `target` (o token, o nome e o sucesso antes e depois) e, no `reroll`, `reroll` (o modo e o d20 mantido); `rolled` são os d20 novos e `value` é o total novo menos o antigo. Com `failure.zeroHp` (Undead Fortitude, versão 56), a falha que vira sucesso devolve o monstro a 0 PV para 1 PV, e o sucesso que vira falha derruba o de 1 PV a 0; se os PV já mudaram, fica com o mestre, com nota.
    - **Cair a 0 PV** (nota 0089, versão 53): quando o dano (`hp.change` ou `damage.apply`) leva um personagem a 0 PV sem matá-lo na hora e a ficha tem um uso para isso (`zeroHp`, `docs/effects-spec.md` 3.39) com o recurso à mão (e, com `whileFeature`, o estado ativo ao cair), o Host guarda a espera em `pendingZeroHp`. Ela vale até a próxima mudança de PV do personagem, que a tira. `zero_hp.resolve` decide: sem `featureId`, não usa; com ele, gasta um uso do recurso e, com `save`, rola a salvaguarda da ficha contra a CD da opção (a base mais `step` por uso já gasto). No sucesso (ou sem salvaguarda), os PV passam ao valor do uso (sai o Inconsciente, a contagem da morte zera) e os estados em `restore` (a Rage) voltam; na falha, continua a 0 PV. Publica `zero_hp`. Opção que não está na espera, sem usos, personagem morto ou fora de 0 PV é `rule_violation`. Remover o personagem descarta a espera.
    - **Uma Reação por rodada:** com o personagem no combate, `combat.usedReactions` guarda quem já reagiu (`characterId`, `round`; um monstro, `tokenId`, nota 0095); uma segunda é `rule_violation` até o início do próximo turno dele, quando sai da lista. Fora do combate, não há limite, só uma nota.
    - **Reações dos monstros** (nota 0095, versão 57): `monster.react` usa a reação `actionId` do bloco do token (uma ação de texto com `reaction`) numa entrada já resolvida. Morto, Incapacitado, sem usos (o `limit` da ação, como em `monster.cast`) ou com a Reação da rodada gasta é `rule_violation`. Num `attack_roll` que acertou: `hit` e `melee_hit` só quando o token é o alvo (`melee_hit` recusa o ataque com `range: "ranged"`; sem `range`, nota), `ally_hit` quando o alvo é outra criatura a até `range` ft dele (sem o mapa, nota). `acBonus` confere o ataque de novo contra a CA mais o bônus (o 20 e o 1 naturais continuam valendo): o acerto que passa a errar tira a proposta pendente; com `untilNextTurn`, o alvo ganha um efeito `flat_bonus` na CA até o início do próximo turno do monstro (só com ele no combate). `then` usa a ação do bloco (ataque ou salvaguarda) contra o token de quem atacou (`attackerTokenId`), depois; com `onlyOnMiss`, só se o ataque passou a errar. No gatilho `roll`, `rollBonus` soma numa `save_roll` (com `targetTokenId`, como o Improve Fate, desfazendo ou aplicando a falha) ou numa `d20_roll` de perícia ou salvaguarda (só o total; a mesa julga), de quem está a até `range` ft. Uma mudança por rolagem (e alvo): uma `roll_reaction` e uma `monster_reaction` não se somam. Publica `monster_reaction`, secreta como a entrada de origem.
- **Salvaguardas forçadas** (nota 0037): um efeito com CD contra um ou mais tokens.
  - **`save.force`:** a origem é uma ação de salvaguarda do bloco do monstro do token, ou um efeito informado (magia de personagem, armadilha). O dano é rolado **uma vez para todos os alvos** (SRD 5.2.1, "Damage against Multiple Targets"). Cada alvo rola a própria salvaguarda: a da ficha do personagem ligado (com as regras do d20) ou a do bloco do monstro (bônus publicado ou o modificador do atributo). Na falha, o alvo sofre o dano todo; no sucesso, metade (cada tipo pela metade, para baixo) ou nada; depois, as defesas do alvo. Com Evasion (`docs/effects-spec.md` 3.36, nota 0086, versão 50), numa salvaguarda de metade no sucesso, o sucesso não sofre dano e a falha sofre metade. O 20 e o 1 naturais não têm efeito especial em salvaguardas. O dano maior que 0 de cada alvo vira uma proposta, como no ataque.
  - **`against`:** o que a salvaguarda evita. As Vantagens/Desvantagens e regras do d20 da ficha que dependem só disso (`against` de uma condição, ou de magia: `spell` vale também para `magic`) passam a valer na rolagem, em vez de lembrete. Sem `against`, vale a primeira condição que a falha impõe.
  - As condições da falha aparecem no resultado ("Na falha: Envenenado"; "Imune a Envenenado" se o alvo for imune); aplicá-las é da Fase 5. Um alvo sem ficha nem bloco de monstro recusa com `rule_violation`.
- **Maestrias de arma** (nota 0038): SRD 5.2.1, "Mastery Properties" (p. 90). O Host diz o que a maestria permite depois do ataque; quem atacou decide se usa.
  - **No `attack.make`:** um ataque com arma da ficha cuja maestria o personagem domina (`weapon_mastery`, `docs/effects-spec.md` 3.9) traz no `attack_roll` o campo `mastery`: a propriedade, as notas do que ela faz agora (pt-BR) e, quando há, a ação de seguimento `action`. Cleave (no acerto), Graze (no erro, com modificador positivo) e Topple (no acerto) têm ação. Push, Sap, Slow, Vex e Nick dependem de posição ou de turnos (Fase 5) e ficam só como nota.
  - **`mastery.use`:** usa a ação de seguimento do `attack_roll` `entryId`, **uma vez por ataque**: já existindo no chat uma entrada com `masteryOf` igual a `entryId`, o Host recusa com `rule_violation`. O Host recalcula a ficha: a arma precisa continuar equipada e com a maestria liberada (senão, `rule_violation`). O resultado tem a visibilidade do ataque original e `masteryOf: entryId`.
    - **Cleave:** `targetTokenId` obrigatório e diferente do alvo original. Novo ataque com a mesma arma (`attack_roll`), com `advantage`/`disadvantage` como em `attack.make` e o dano sem o modificador de atributo, a menos que ele seja negativo. Esse segundo ataque não oferece outro Cleave (1 vez por turno). Distância e alcance ficam com o mestre.
    - **Graze:** dano igual ao modificador do atributo do ataque, do tipo de dano da arma, passando pelas defesas do alvo; entrada `mastery_damage` e, com dano maior que 0, proposta para o mestre.
    - **Topple:** salvaguarda de Constituição do alvo, CD 8 + modificador do atributo do ataque + proficiência; entrada `save_roll` sem dano, com "Na falha: Caído" (aplicar a condição é da Fase 5).
    - `targetTokenId`, `advantage` e `disadvantage` só valem no Cleave; em outra maestria, `rule_violation`.
- **Combate e iniciativa** (nota 0039): SRD 5.2.1, "Combat" e "Initiative". Um combate por vez, guardado em `combat`.
  - **`combat.start`:** começa o combate com os tokens enviados (todos precisam existir; já havendo combate, `rule_violation`). O Host rola a iniciativa de cada um: a da ficha do personagem ligado (teste de Destreza, com as regras do d20 da ficha), o bônus de iniciativa publicado no bloco do monstro, ou `+0` para um token sem ficha nem monstro (com nota). Os tokens de `surprisedTokenIds` (subconjunto de `tokenIds`) rolam com Desvantagem (Surpresa). Os combatentes ficam em ordem decrescente de iniciativa; no empate, o maior modificador vem antes e, persistindo, a ordem de `tokenIds`. O mestre ajusta a ordem com `combat.set_initiative`. Começa na rodada 1, no primeiro da ordem. Registra `initiative_roll` e `combat_event` (`started`) no chat.
  - **`combat.add`:** põe tokens num combate em andamento, rolando a iniciativa como no início; token já no combate recusa com `rule_violation`. O combatente da vez continua o mesmo.
  - **`combat.remove`:** tira o token do combate. Se era a vez dele, a vez passa ao próximo da ordem (sem mudar a rodada, a menos que ele fosse o último). O último combatente a sair encerra o combate. Remover um token do mapa (`token.remove`) também o tira do combate.
  - **`combat.set_initiative`:** troca a iniciativa de um combatente (override do mestre) e reordena, mantendo o combatente da vez.
  - **`combat.next`:** passa a vez ao próximo; depois do último, volta ao primeiro e a rodada aumenta (registra `combat_event` `round`). O jogador pode passar só a vez de um combatente que controla (personagem dele, ou token em que está em `ownerIds`).
  - **`combat.previous`:** volta uma vez (desfazer um `combat.next`); na rodada 1, no primeiro, não volta.
  - **`combat.end`:** encerra o combate (`combat: null`) e registra `combat_event` (`ended`).
  - Sem combate, `combat.add`, `combat.remove`, `combat.set_initiative`, `combat.next`, `combat.previous` e `combat.end` recusam com `rule_violation`.
- **Condições** (nota 0040): SRD 5.2.1, "Conditions" (Rules Glossary). O estado guarda as condições ativas e o nível de Exaustão de cada personagem e de cada token que não é personagem.
  - **Alvo:** `{ characterId }` ou `{ tokenId }`. Um token que representa um personagem grava no personagem (o token não tem condições próprias). Quem pode: o mestre; o jogador no próprio personagem e nos tokens em que está em `ownerIds`, como em `hp.change`.
  - **`condition.add`:** põe a condição; já presente, `rule_violation`. Alvo imune à condição (ficha do personagem ou bloco do monstro): o jogador é recusado com `rule_violation`; o mestre aplica mesmo assim (override), e o log registra a imunidade.
  - **`condition.remove`:** tira a condição; ausente, `rule_violation`.
  - **`exhaustion.set`:** define o nível de Exaustão (0 tira). Cada nível dá `-2` nos testes d20 e `-5 ft` no deslocamento, pela ficha (`docs/effects-spec.md` 3.10); no nível 6, a criatura morre (o log avisa). Imunidade a Exaustão segue a regra de `condition.add` para subir o nível.
  - Cada mudança registra `condition_changed` no chat. Os efeitos de cada condição nas rolagens são do motor (`docs/effects-spec.md` 3.10, nota 0041). Nas rolagens do Host (`roll.d20`, `attack.make`, `save.force`, `mastery.use`, iniciativa):
    - personagens: pela ficha;
    - monstros: pelo bônus do bloco, com a Exaustão (−2 por nível) e as condições deles;
    - ataques: as condições do alvo também contam, com a distância entre os tokens do atacante e do alvo no mesmo mapa.
- **Durações por turno** (nota 0042): só com combate em andamento.
  - **`condition.add` com `until`:** a condição termina no início (`turn_start`) ou no fim (`turn_end`) do **próximo turno** do combatente `tokenId`: o primeiro turno dele que começa depois de agora (se for a vez dele, o da rodada seguinte). Sem combate, ou com `tokenId` fora do combate, `rule_violation`. O Host guarda `until` com a rodada calculada (`{ at, tokenId, round }`).
  - **Fim da duração:** a cada `combat.next`, o Host tira as condições e os efeitos temporários que terminam no fim do turno que acabou ou no início do turno que começou, registrando no chat (`condition_changed` com a nota "Fim da duração", `timed_effect` `ended`). Um combatente que sai do combate encerra as durações presas aos turnos dele; `combat.end` encerra todas. `combat.previous` não devolve o que já terminou.
  - **Efeitos temporários das maestrias** (`combat.effects`): com combate e o atacante no combate, o acerto aplica sozinho:
    - Sap: Desvantagem na próxima jogada de ataque do alvo, até o início do próximo turno do atacante;
    - Vex: Vantagem na próxima jogada de ataque do atacante contra o alvo, até o fim do próximo turno do atacante; precisa de dano;
    - Slow: deslocamento do alvo −10 ft, até o início do próximo turno do atacante, sem acumular; precisa de dano. É uma marca no token: o deslocamento não é controlado pelo Host.
  - Sap e Vex se gastam na jogada de ataque que afetam (o Host aplica e remove na mesma `attack.make`). Cada efeito novo registra `timed_effect` `started`. Sem combate, as maestrias continuam só como nota (nota 0038).
- **Salvaguardas contra a Morte** (nota 0044): SRD 5.2.1, "Dropping to 0 Hit Points" (p. 17–18). Só personagens; um monstro a 0 PV morre, a critério do mestre (como antes). O estado fica em `characters[id].deathSaves`. As regras são do motor (`engine/death.ts`); o Host as aplica em toda mudança de PV de personagem (`hp.change`, `damage.apply`, curas de turno):
  - **Cair a 0 PV:** o personagem fica Inconsciente (o Host põe a condição, com `condition_changed`). Se sobra dano maior ou igual aos PV máximos (dano massivo), morre.
  - **Dano com 0 PV:** uma falha; duas se o dano veio de um Acerto Crítico (`damage.apply` de um `attack_roll` crítico); morte se o dano for maior ou igual aos PV máximos. Um personagem Estável que sofre dano deixa de estar Estável.
  - **Recuperar PV:** zera sucessos e falhas, tira o estável e a condição Inconsciente. Um personagem morto não recupera PV (`rule_violation`): o mestre o revive com `death.set` antes.
  - **No início do turno** (`combat.start` para o primeiro da ordem, `combat.next`), um personagem com 0 PV que não está Estável nem morto faz a salvaguarda: o Host rola com a ficha (`deathSave`: Vantagens, regras do d20, bônus de `save.all`). Total 10 ou mais é sucesso; menos, falha. 1 natural: duas falhas. 20 natural (ou o que conta como 20, Survivor): recupera 1 PV. Três sucessos: Estável (contagem zerada). Três falhas: morto. A rolagem vem antes dos lembretes e da cura do turno.
  - **`roll.d20` com `death_save`:** de um personagem morrendo fora do combate (o token dele não está no combate), conta como acima; morrendo e no combate, `rule_violation` (o Host rola no início do turno); sem estar morrendo, é uma rolagem comum, sem efeito.
  - **`death.set`:** o mestre define o estado (estabilizar com Medicine ou Spare the Dying, reviver, corrigir).
  - **Exaustão 6** (`exhaustion.set`) num personagem também o marca como morto.
  - Cada mudança registra no chat `death_save` (a rolagem) ou `death_state` (dano, cura, morte, ajuste do mestre).
- **Conjurar** (nota 0053): a ficha lista as magias que o personagem pode conjurar (`spellcasting.castable`: truques, magias das classes e concedidas, com o círculo, se é ritual, se exige Concentração, se pode usar espaço e se tem uso gratuito).
  - **`spell.cast`:** conjura a magia `spellId` da ficha. Fora da ficha, ou vestindo armadura sem treinamento (`spellcasting.canCast` falso), `rule_violation`. `using`:
    - `{ slot }`: gasta um espaço (como `spell_slot.spend`) de círculo igual ou maior que o da magia, ou da Magia de Pacto, se o círculo dela bastar. A magia precisa poder usar espaço;
    - `"free"`: truque, magia concedida à vontade, ou magia concedida com usos por descanso (gasta um uso do recurso `spell_<id>`, como `resource.spend`);
    - `"ritual"`: magia com a tag ritual, sem espaço (leva 10 minutos a mais).
    Outra forma, ou sem espaço ou uso disponível, `rule_violation`.
  - Magia com Concentração passa a ser a Concentração do personagem (como `concentration.set`; a anterior termina). Conjurar de novo a mesma magia mantém a Concentração.
  - Uma magia de 1º círculo ou mais tira o personagem do descanso em andamento ("Casting a spell other than a cantrip" interrompe).
  - `ability`: o atributo de conjuração, quando a magia vem de mais de uma fonte (`castable.casters`: atributo, CD e bônus de ataque de cada uma). Sem ele, o de maior CD. Um atributo que a magia não tem, `rule_violation`.
  - Registra `spell_cast` no chat, com o texto da magia. O gasto do espaço ou do uso vai nessa entrada, sem `spell_slot` ou `resource` à parte.
  - **Free Casting** (nota 0111, versão 70): com o efeito `slot_refund` e um espaço de até `maxSlotLevel`, o Host rola o dado; se der o círculo do espaço, ele não é gasto. O resultado vai nas notas do `spell_cast`.
  - **Metamagic** (nota 0109, versão 68): `metamagic.options` são as opções (efeito `metamagic`), conferidas pelo motor contra a magia: desconhecida, repetida, mais de uma sem o `second_option` ativo, uma que a magia não aceita, `damageType` sem `transmuted` ou fora dos seis tipos, ou pontos de menos, `rule_violation` (sem gastar nada). O Host gasta os pontos (com o `free_once_per_turn` ativo, a opção mais cara sai de graça uma vez no turno de quem conjura, anotada em `combat.usedRiders` com `riderId: "metamagic_free"`), calcula as partes um círculo acima (`twinned`), troca os tipos de dano (`transmuted`), grava `advantage: true` na Concentração (`extended`) e guarda as opções em `metamagic` no `spell_cast`, com as notas.
  - **Metamagic depois da rolagem** (nota 0110, versão 69): `spell.metamagic` usa uma opção na entrada `entryId` de uma magia conjurada por um personagem (com `spellOf`), pelo dono dele ou pelo mestre. Vale mesmo com outra opção já usada na conjuração, gasta o custo da opção (ou é a opção sem custo do turno, como na conjuração) e cada uma vale uma vez por entrada. Recusa com `rule_violation` a opção desconhecida, os pontos de menos, a entrada que não é de magia ou de um monstro.
    - **`empowered`:** rola de novo os dados `dice` do dano (`group` e `die` nos grupos da entrada; `result`, o projétil, num `spell_damage`), até o modificador de CAR (mínimo 1), num `attack_roll`, `save_roll` ou `spell_damage` com proposta pendente. Vale o novo valor; o Host troca cada proposta pendente pelo dano novo, pelas defesas do alvo (no `save_roll`, pelo resultado atual da salvaguarda; no ataque que errou com metade, pela metade). Recusa o dano já mudado (`roll_reaction` no dano ou outro Empowered), a proposta com uma reação ao dano, a salvaguarda que espera o mestre ou a inspiração, e a entrada sem proposta pendente. Publica `metamagic_roll`.
    - **`seeking`:** rola de novo o d20 de um `attack_roll` de magia que errou, no mesmo modo e com o resto do total igual (o modificador, os dados somados). Publica um `attack_roll` novo com `rerollOf` e a nota, como um ataque daquela parte: no acerto, o dano (com o Overchannel, se ainda é o turno), as condições do acerto e a proposta; os efeitos de combate gastos no ataque original não se gastam de novo. A metade do dano proposta no erro sai. `damageType` escolhe o tipo quando a parte deixa a escolha e o erro não o registrou. Recusa o acerto, o d20 já mudado (`roll_reaction`, `monster_reaction`), o ataque já rolado de novo e a própria rolagem nova.
  - **Overchannel** (nota 0110, versão 69): `overchannel: true` exige o efeito `overchannel` na ficha, um espaço de magia de 1º até `maxSlotLevel` e uma magia do filtro que causa dano (numa magia só de texto, nota). O Host conta o uso em `resourcesSpent.overchannel` (o descanso curto guarda; o longo zera) e grava em `overchannel` no `spell_cast` o número do uso e, no combate, o turno (`round` e `turnTokenId`). Do segundo uso em diante, rola o dano em quem conjurou (tantos dados por círculo do espaço quanto o número do uso) e, com um token dele no mapa, cria a proposta, ignorando Resistência e Imunidade (`backlash`, com o `proposalId`). No `spell.effect` (e no Seeking), o dano da magia sai no máximo enquanto for o turno gravado; depois, normal, com nota no `attack_roll`. Fora do combate, o dano é máximo, com nota.
  - **Magia estruturada** (nota 0055): com `resolution` no compêndio, o `spell_cast` leva `effect`: a magia (`spellId`), o atributo, a CD, o bônus de ataque e as partes já calculadas no círculo usado e no nível do personagem (dados com a escala por círculo e a melhoria do truque, o modificador somado, a quantidade de ataques ou projéteis). As magias só de texto continuam sem `effect`: o efeito fica com a mesa (formulário de salvaguarda, ataque).
  - **Reforços das características** (nota 0103, versão 64): as partes já vêm com os `spell_boost` da ficha aplicados pelo motor (o modificador no dano, a metade no erro do truque, a cura a mais ou no máximo, e partes `heal` a mais para o Blessed Healer e o Improved Blessed Strikes), e cada reforço deixa uma nota no `spell_cast`. Nas partes `attack` e `damage`, `bonusOnce` soma só na primeira rolagem de dano (o primeiro alvo da lista; Empowered Evocation).
  - **`spell.effect`:** usa a parte `part` do `effect` do `spell_cast` `entryId` contra os tokens `targetTokenIds`, com a CD e o bônus gravados na entrada. O Host recalcula a ficha só para as Vantagens e Desvantagens do ataque. Recusa com `rule_violation`:
    - entrada que não é `spell_cast` ou não tem `effect`, ou parte que não existe;
    - magia instantânea (`duration` "Instantaneous") cuja parte já foi usada (alguma entrada com `spellOf` igual a `{ entryId, part }`);
    - magia com Concentração quando o personagem não está mais concentrado nela;
    - parte com tipos de dano à escolha sem `damageType` da lista;
    - salvaguarda com condição à escolha (`conditionChoice`, Blindness/Deafness) sem `condition` da lista, ou `condition` numa parte sem escolha;
    - `advantage`/`disadvantage` fora de uma parte de ataque (Vantagem de quem ataca) ou de salvaguarda (Vantagem dos alvos: Charm Person contra quem está lutando);
    - mais alvos que `count` (ataques ou projéteis; na salvaguarda, cura e condição, o máximo de alvos, quando há), ou alvo repetido numa salvaguarda, cura ou condição;
    - `careful` ou `heightened` (nota 0109, versão 68) fora de uma salvaguarda, numa magia conjurada sem a opção, com alvo fora de `targetTokenIds` ou, no `careful`, mais alvos que o modificador de CAR de quem conjurou (mínimo 1). Os do `careful` passam sozinhos e sem dano; o do `heightened` rola com Desvantagem.
    - `sculpt` (nota 0114, versão 73): sem o `sculpt_spells` na ficha de quem conjurou, numa magia fora do filtro dele, fora de uma salvaguarda, com alvo fora de `targetTokenIds` ou mais de 1 + o círculo da magia, `rule_violation`. Os escolhidos passam sozinhos e sem dano, como no `careful`, com a nota do nome da característica.
    As demais magias (duração, sem Concentração: Fire Shield) podem usar a parte de novo; o mestre acompanha pelo chat. Por tipo de parte:
    - **`attack`:** um ataque de magia por alvo (o mesmo alvo pode vir mais de uma vez: dois raios do Scorching Ray), cada um com o próprio d20 e o próprio dano, como no `attack.make`: CA, crítico, condições do alvo, Sap e Vex (gastos no primeiro ataque que os usa). Com `onMiss: "half"` (Acid Arrow), o erro causa metade do dano. Registra um `attack_roll` por alvo, com `spellOf`. As condições do acerto entram direto no alvo.
    - **`save`:** uma salvaguarda por alvo contra a CD, com o dano rolado uma vez, como no `save.force`, `against: { source: "spell" }` e a primeira condição da falha. Registra `save_roll` com `spellOf`. As condições da falha entram direto em quem falhou.
    - **`damage`:** cada projétil (alvo) rolado à parte, com as defesas do alvo. Registra `spell_damage`.
    - **`heal`** (nota 0058): a cura é rolada uma vez para todos e entra direto nos PV de cada alvo (no personagem, como `hp.change`: sai de Inconsciente, zera as Salvaguardas contra a Morte; num token de monstro, nos PV dele). `full`: todos os PV. `temporary`: PV temporários. `endConditions`: as condições que a cura termina. Personagem morto ou token sem PV ficam de fora, com nota. Registra `spell_applied`.
    - **`condition`** (nota 0058): as condições entram direto nos alvos, sem salvaguarda (Invisibility). Registra `spell_applied`.
    - **`buff`** (nota 0060): os efeitos do catálogo (`effects`, mais os da opção `option`, obrigatória quando a parte tem `options`) entram na ficha de cada personagem alvo como um ajuste ligado à magia (`adjustments` com `spell: { characterId, spellId }`, nome "Bless (Elara)"). Um ajuste da mesma magia no alvo, de quem quer que tenha conjurado, é substituído ("a mesma magia não se acumula"). `endConditions`: as condições que a magia termina. Num token de monstro, o efeito fica em `spellEffects` do token (nota 0062), com nota se parte dele não entra no bloco. Registra `spell_applied`. O efeito sai quando a Concentração de quem conjurou nessa magia termina (`spell_effect_ended` com `reason: "concentration"`), ou com `adjustment.remove` (`token.effect_remove` num token) por quem o controla ou pelo mestre (`reason: "removed"`); um efeito sem Concentração (Mage Armor, Aid) fica até ser encerrado assim.
    - **`save` com `onFailEffects`** (nota 0062, versão 28): os efeitos entram em quem falhou, como no `buff` (Bane, Slow, Faerie Fire), e o Host registra `spell_applied` com eles.
    - **Desde a versão 29** (nota 0063): `option` também vale na salvaguarda com `options` (efeitos de quem falha). `weaponId` (o `instanceId` de uma arma empunhada) é obrigatório quando a parte `buff` tem `weapon`, com um único personagem como alvo; os efeitos ficam num ajuste com `weapon`. `effectsEnd` grava `until` no efeito, que o Host encerra no turno (`spell_effect_ended` com `reason: "duration"`). Uma marca (`target_damage`) ou magia de arma sai do alvo anterior quando quem conjurou a usa em outro (`reason: "replaced"`).
    O dano maior que 0 de cada alvo vira uma proposta, como no ataque. As condições (nota 0058): pula as que o alvo já tem e as de que é imune (com nota); cada uma registra `condition_changed`. `conditionsEnd` diz até quando duram:
    - `spell`: ligadas à magia (`spell: { characterId, spellId }` na condição). Quando a Concentração de quem conjurou nessa magia termina (por qualquer motivo, inclusive conjurar outra), o Host tira essas condições de todos os personagens e tokens, com `condition_changed` ("Fim de Hold Person").
    - `caster_turn_start`/`caster_turn_end`: até o início ou o fim do próximo turno de quem conjurou (`until`, como no `condition.add`), se ele estiver no combate; sem combate, sem duração, com nota.
    - sem `conditionsEnd`: ficam até alguém tirar (Caído, "for 1 minute" com salvaguardas repetidas).
    Num personagem, Incapacitado (ou o que o inclui) encerra a Concentração dele, como no `condition.add`.
- **Recursos de classe e de espécie** (nota 0052): a ficha lista os recursos (`resources`, do efeito `resource`, `docs/effects-spec.md` 3.24) com o máximo e a recarga; o personagem guarda os usos gastos.
  - **`resource.spend`:** gasta `amount` usos (1, se não vier) do recurso `resourceId` da ficha. Recurso fora da ficha, ou menos usos disponíveis que `amount`, `rule_violation`.
  - **`resource.restore`:** recupera `amount` usos gastos (Font of Inspiration com espaço de magia, Sorcerous Restoration, ajuste do mestre). Mais que os gastos, `rule_violation`.
  - **Descansos:** o longo devolve todos; o curto devolve todos os `short_rest` e 1 de cada `short_rest_one`.
  - Cada mudança registra `resource` no chat.
- **Espaços de magia** (nota 0051): SRD 5.2.1, "Spell Slots" e "Pact Magic". A ficha dá quantos espaços há de cada círculo (`spellcasting.slots`) e os da Magia de Pacto (`pactSlots`, todos do mesmo círculo); o personagem guarda só os gastos.
  - **`spell_slot.spend`:** gasta um espaço do círculo `level`, ou um da Magia de Pacto (`"pact"`). Sem espaço disponível desse tipo, `rule_violation`. Conjurar ainda não gasta sozinho (PR 4 da Fase 6): o jogador gasta ao conjurar.
  - **`spell_slot.restore`:** recupera um espaço gasto (Arcane Recovery, Font of Magic, ajuste do mestre). Sem espaço gasto desse tipo, `rule_violation`.
  - **`spell_slot.convert` e `spell_slot.create`** (Font of Magic, nota 0109, versão 68): exigem `slotConversion` na ficha. `convert` gasta o espaço e devolve pontos iguais ao círculo, até o máximo (pontos já no máximo, ou sem espaço disponível, `rule_violation`). `create` gasta o custo do círculo (fora da lista que o nível permite, ou pontos de menos, `rule_violation`) e soma um em `spellSlotsSpent.created`, que aumenta o total do círculo e sai no descanso longo. Registram `spell_slot` com `event` `converted` ou `created` e `points` (quantos pontos, o recurso e quantos restam).
  - **Descansos:** o longo devolve todos; o curto devolve os da Magia de Pacto ("You regain all expended Pact Magic spell slots when you finish a Short or Long Rest").
  - Cada mudança registra `spell_slot` no chat.
- **Descansos e Dados de Vida** (nota 0050): SRD 5.2.1, "Short Rest" e "Long Rest" (Rules Glossary). O descanso em andamento fica em `rest` (`{ kind, characterIds }`, ou `null`); o mestre decide quando o grupo descansa.
  - **`rest.start`:** começa um descanso curto ou longo para os personagens. Com combate em andamento, outro descanso em andamento, personagem inexistente ou com 0 PV ("To start a Short Rest, you must have at least 1 Hit Point"), `rule_violation`.
  - **`hit_dice.spend`:** só no descanso curto e para um personagem dele. Gasta um Dado de Vida do tamanho `die` (a ficha diz quantos há de cada tamanho; sem nenhum disponível, `rule_violation`). O Host rola o dado e soma o modificador de Constituição: cura esse total, no mínimo 1. Um por vez, para o jogador decidir o próximo depois de ver o resultado.
  - **`rest.finish`:** termina o descanso e aplica os benefícios a quem continua nele. No longo: PV cheios, todos os Dados de Vida de volta, Exaustão −1. Os PRs seguintes da Fase 6 acrescentam a recuperação dos espaços de magia e dos recursos de classe.
  - **`rest.cancel`:** interrompe o descanso de todos, sem benefícios.
  - **Interrupções:** `combat.start` interrompe o descanso de todos. Dano num personagem que descansa o tira do descanso ("An interrupted Short Rest confers no benefits"). O último a sair encerra o descanso.
  - Cada passo registra `rest` no chat; cada Dado de Vida gasto, `hit_die`.
- **Concentração** (nota 0045): SRD 5.2.1, "Concentration" (Rules Glossary). Só personagens; o estado fica em `characters[id].concentration`.
  - **`concentration.set`:** o personagem passa a se concentrar na magia `spellId`, que precisa estar na ficha (truques, magias conhecidas ou preparadas, magias concedidas) e exigir Concentração (`spellcasting.concentration` da ficha); senão, `rule_violation`. Morto ou Incapacitado, `rule_violation`. Já concentrado em outra, a anterior termina (registro `replaced`).
  - **`concentration.end`:** encerra (sem Concentração, `rule_violation`).
  - **Dano:** a cada dano de PV maior que 0 num personagem concentrado (`hp.change`, `damage.apply`), o Host rola a salvaguarda de Constituição pela ficha, com `against: { concentration: true }` (Eldritch Mind), CD = o maior entre 10 e metade do dano (arredondada para baixo), até 30. Na falha, a Concentração termina. Uma magia em `spellcasting.keepConcentration` (efeito `keep_concentration`, Relentless Hunter) não pede a salvaguarda; o chat registra. Com `advantage` na Concentração (Extended Spell, nota 0109), a salvaguarda tem Vantagem.
  - **Incapacitado ou morto:** a Concentração termina quando o personagem ganha uma condição que inclui Incapacitado (Incapacitado, Paralisado, Petrificado, Atordoado, Inconsciente; também ao cair a 0 PV) ou morre (`deathSaves.dead`).
  - Cada mudança registra `concentration` no chat; a salvaguarda, `concentration_save`.
- **Lembretes e curas de turno** (nota 0043): a ficha do personagem ligado a um combatente traz `triggers`, dos efeitos `reminder` e `turn_start_heal` (`docs/effects-spec.md` 3.21 e 3.22). O Host os publica numa entrada `turn_trigger` por combatente e momento, só quando há algo a dizer:
  - `initiative`: depois do `initiative_roll` de `combat.start` e de `combat.add`, para cada token que rolou;
  - `turn_start`: no combatente que começa o turno, em `combat.start` (o primeiro da ordem) e em `combat.next`;
  - `turn_end`: no combatente cujo turno acabou, em `combat.next`.
  - O `when` de cada efeito é avaliado com o estado **depois** das durações encerradas no mesmo `combat.next` (uma condição que acabou de terminar não gera lembrete).
  - `turn_start_heal` aplica a cura nos PV do personagem no mesmo patch e registra o valor recuperado; sem PV a recuperar (cheio, ou 0 PV com `bloodiedOnly`), não aparece.
  - `combat.previous` e `combat.remove` não disparam lembretes nem curas.
- **`token.create` com `characterId`:** o token representa esse personagem (o Host confere que ele existe). Remover o personagem não remove o token: o `characterId` volta a `null`.
- **Tokens ocultos e indicação de morto** (nota 0070):
  - **`token.hidden`:** o mestre esconde (`hidden: true`) ou revela (`hidden: false`) um token para os jogadores. O Host filtra o token do estado enviado a quem não é mestre (seção 2.12).
  - **`token.dead`:** o mestre marca (`dead: true`) ou desmarca (`dead: false`) um token como morto (override manual). Em um token ligado a personagem, também atualiza `characters[characterId].deathSaves.dead` (com registro `death_state` e quebra de Concentração ao morrer). Num monstro, marcar como morto encerra a Concentração dele.
  - **Marca automática a 0 PV:** quando um token que não é personagem cai a 0 PV (`hp.change` ou `damage.apply`) ou atinge Exaustão 6 (`exhaustion.set`), o Host marca `dead: true` automaticamente (assim jogadores também veem a marca visual mesmo sem receber `token.hp`). Quando o token é curado acima de 0 PV (`hp.change` de cura ou cura de magia), o Host limpa `dead: false`. O mestre sempre pode sobrescrever com `token.dead` (ex.: dano não letal a 0 PV).
- **Dano extra nos ataques** (nota 0077, versão 41): `attack.make` com arma da ficha aceita `riders`, o dano extra de `mode: "choice"` que quem ataca marcou (`docs/effects-spec.md`, 3.29), com `damageType` quando há tipos à escolha. O que não está no ataque, repetido, já usado no turno ou sem o que gastar é `rule_violation`, antes de rolar. No acerto, os marcados e os automáticos entram como grupos do dano, com a fonte; o gasto só acontece no acerto. O combate guarda em `usedRiders` os de uma vez por turno (`characterId`, `riderId`, `round`, `turnTokenId`), que não chegam aos jogadores.
  - **Opções do dano extra** (nota 0085, versão 49): `options` são as opções do dano extra marcado (`docs/effects-spec.md`, 3.35), trocadas por dados dele. Desconhecida, repetida, acima do limite, sem o item exigido (`requires`) ou custando mais dados do que há é `rule_violation`, antes de rolar; pode custar todos. No acerto, o dano extra rola só os dados que sobram (nenhum, sem grupo) e as opções agem no alvo depois, na ordem, cada uma a partir do estado que a anterior deixou, como uma característica usada no ataque: `feature_used` com `featureId` (o id da opção), `attackOf` e o custo nas notas, e as partes como no `feature.use`. O dano do próprio ataque não encerra as condições com `endsOnDamage` que elas impõem. No erro, nada é usado.
  - **Regras passivas na rolagem** (nota 0086, versão 50): um alvo com `attacks_against` `no_advantage` (Elusive) tira toda Vantagem do ataque contra ele, com as anuladas num lembrete. Uma arma com `damage_twice` (Savage Attacker) rola os dados duas vezes no acerto e fica com o maior, com os dois totais nas notas; no combate, uma vez por turno, anotado em `usedRiders` com `riderId: "damage_twice"`.
- **Invocações** (nota 0119, versão 76): criaturas criadas a partir de blocos do compêndio por uma magia (`summon` da magia, calculado no círculo usado e copiado no `spell_cast`) ou por um item (`summon` do item ou da variante; a linha do inventário traz a oferta).
  - **`summon.place`:** `from` é o `spell_cast` (`entryId`, de um personagem; uma vez por conjuração, e com a Concentração da magia ainda nela, se exige) ou o item no inventário (`characterId`, `instanceId`; sintonizado se exige, gasta uma carga se tem cargas e uma unidade se é consumível). `picks` traz uma criatura por token: `monsterId` entre as opções e `at`, o canto do token em unidades do mundo. O motor confere as escolhas (`checkSummonPicks`: somadas, até a menor quantidade das opções usadas); num sorteio (`random`, Bag of Tricks), `monsterId` vem vazio e o Host rola a criatura (uma por uso). Quem invoca precisa de um token no mapa, e cada criatura aparece a até `range` pés dele (a distância do motor). Fora disso, `rule_violation`; só o dono do personagem ou o mestre invoca (`not_allowed`).
    - Cada token nasce do bloco (tamanho, PV médios), com o dono do personagem como dono e `summon` com quem invocou, a fonte, a chave (a magia ou o item), a Concentração que o mantém (a da magia; no item com `concentration`, o Host começa a Concentração no item, com o id dele) e se some a 0 PV. Nomes repetidos ganham número ("Skeleton 2"). Com `unique` (Find Familiar), a criatura anterior da mesma fonte e de quem invocou sai (`summon_ended` com `replaced`).
    - No combate, com quem invocou nele: `initiative: "after"` entra com a iniciativa dele e `follows` apontando para ele, logo depois dele na ordem (também ao mudar a iniciativa ou entrar outro combatente); `"own"` rola a iniciativa como o `combat.add`.
    - Publica `summoned` (o `spell_cast` em `entryOf`, quem invocou, a fonte, as criaturas e as notas: o sorteio, a duração).
  - **Monstros que invocam** (nota 0120, versão 77): `from` com `tokenId` e `actionId` usa a ação de texto com `summon` do bloco (Animate Trees, Create Specter); só o mestre, com o uso da ação, o token do monstro no mapa e o monstro vivo. As criaturas ficam com os donos do token do monstro. Com `maxActive`, mais do que isso da mesma ação e do mesmo monstro é `rule_violation`; com `withSummoner`, a criatura sai quando quem invocou morre ou sai da mesa (`summon_ended` com `summoner_gone`).
  - **`monster.split`** (nota 0120, versão 77): quando o dano aplicado a um monstro com a ação `split` dispara a regra (um dos tamanhos, `minHp` PV ou mais depois do dano, e Sangrando com este dano ou um dos tipos no dano, mesmo zerado pela imunidade, que então vira proposta de 0), o `damage_applied` traz `split` com a ação, se a Reação dele não foi gasta. O mestre manda `monster.split` com essa entrada: o Host tira o monstro e cria dois, um tamanho menores, com metade dos PV atuais cada (arredondada para baixo) como PV máximos, as condições dele, no espaço dele e ao lado, na iniciativa dele, com a Reação gasta; publica `summoned` com `entryOf` (uma vez por entrada). Sem `split`, Reação já gasta ou monstro fora da mesa, `rule_violation`.
  - **Membros decepados** (nota 0120, versão 77): o combate guarda em `turnDamage` o dano por tipo que os monstros com `severed_limb` sofreram no turno (pelo `damage.apply`). Antes de passar o turno (`combat.next`), o Host aplica a regra (`docs/effects-spec.md`, 3.72): cria o membro no espaço do monstro, com `summon` dele, logo depois dele na iniciativa, e sobe a Exaustão do monstro (o contador fica em `uses.spent.severed_limbs`); depois zera o `turnDamage`. Quando o monstro recupera PV, a Exaustão dos membros sai (`condition_changed`).
  - **`summon.dismiss`:** o mestre, quem controla o token ou o dono de quem invocou tira a criatura (`summon_ended` com `dismissed`). Num token que não foi invocado, `rule_violation`.
  - **Fim automático:** depois de cada mudança, o Host tira as criaturas com `vanish` que caíram a 0 PV (`zero_hp`) e as mantidas por uma Concentração que acabou ou trocou de magia (`concentration`). Tirar a criatura faz o mesmo que `token.remove`. A duração em horas e dias fica com a mesa: `duration` vai no token e no chat.
- **Formas** (nota 0121, versão 78): o personagem assume o bloco de uma criatura do compêndio; a ficha calcula a forma por cima (`docs/effects-spec.md`, "A forma ativa").
  - **`form.start`:** `target` é o personagem (`characterId`) ou um token (`tokenId`; o de um personagem muda o personagem). Morto, `rule_violation`. `source` é a característica (`featureId: "wild_shape"`: o dono ou o mestre; Incapacitado, `rule_violation`; uma forma de `knownForms` da ficha, com um uso do recurso `wild_shape` a cada vez, mesmo trocando de forma; PV temporários iguais ao nível de druida) ou a magia conjurada (`entryId` do `spell_cast` com `shape`: quem controla quem conjurou, personagem ou monstro, ou o mestre; com a Concentração de quem conjurou; `target: "self"` só em quem conjurou; a criatura cabe nos tipos, no tamanho e no ND máximo do `shape`, que com `target` é o ND do monstro ou o nível do personagem; sem `reshape`, a forma de um alvo não muda mais; sem `many`, a magia vale para um alvo só, contando quem fez a salvaguarda; PV temporários iguais aos PV médios da primeira forma da conjuração em cada alvo). Com `save` e sem `willing`, o Host rola a salvaguarda do alvo (contra magia, CD `dc` do `shape`) numa entrada `save_roll` com `failure.form`; a forma só entra na falha (com Resistência Lendária ou dado de inspiração, quando a falha for decidida). `willing` num monstro sem dono jogador é só do mestre. Os PV temporários não se somam: fica o maior. `keepItems` (só no `target: "self"`): os itens continuam valendo. Grava `form` no personagem ou no token (com `size`, o tamanho do token antes), muda o tamanho dos tokens para o do bloco e publica `form_changed` (`started` ou `changed`). Num token de monstro, o bloco da forma vale para as ações, as salvaguardas, a CA, os deslocamentos, os sentidos e as defesas, com os PV do token, o ND e o tipo do monstro (o tipo da forma com `takesType`).
  - **`form.start` num token de monstro com `featureId`** (nota 0125): a troca de bloco (Incubus Form, Succubus Form), só o mestre; o traço `featureId` do bloco tem `becomes` com o `monsterId` pedido; o token não pode estar em outra forma nem no Shape-Shift. A forma tem `swap` (o bloco inteiro troca, com os PV do token) e `locked`. Volta pelo `form.end`, que também desfaz o `shift`.
  - **`monster.shift`:** `{ tokenId, formId }`, uma forma do Shape-Shift do bloco do token (`formId`) ou `null` (a forma verdadeira); quem controla o token ou o mestre. Morto, sem Shape-Shift no bloco atual (numa forma de magia, nenhum), na forma pedida ou a 0 PV na forma `atZeroHp` (Misty Escape): `rule_violation`. Grava `shift` no token (`formId` e o tamanho antes), muda o tamanho do token para o da forma (ou o de antes) e publica `form_changed` com a fonte `Shape-Shift`. Na forma, valem os deslocamentos e os efeitos dela e só as ações de `onlyIn` que incluem a forma (com `noActions`, só a troca). Depois de cada mudança, o monstro que acabou de morrer a 0 PV com `atZeroHp` no Shape-Shift (Misty Escape) toma essa forma e não morre; o mestre marca morto à mão (sol, água corrente).
  - **`form.end`:** `target` como no `form.start`; quem controla a criatura ou o mestre; sem forma, ou numa forma `locked` (Polymorph e True Polymorph em quem não conjurou) sem ser o mestre, `rule_violation`. Volta ao tamanho da ficha sem a forma (o `size` guardado, no token); numa magia, os PV temporários que sobraram somem. Publica `form_changed` com `ended`. O Host também encerra a forma com a morte, com Incapacitado (Wild Shape), com o fim da Concentração de quem conjurou, sem os PV temporários (`endsWithoutTempHp`, Polymorph) e quando a falha da salvaguarda vira sucesso (motivo `saved`).
  - **Fim automático:** depois de cada mudança, a forma acaba com a morte (`dead`), no Wild Shape também com Incapacitado (`incapacitated`), e na magia quando a Concentração dela acaba (`concentration`).
  - **Na forma:** conjurar (e começar Concentração) é recusado quando a forma não guarda a conjuração (Wild Shape). O `attack.make` com `attacker: { tokenId, actionId }` no token do personagem usa as ações do bloco da forma, com quem controla o personagem.
- **Recusas** (`IntentResult` com `rejected`): `not_allowed` para permissão (jogador num `Intent` do mestre, token de outro jogador); `rule_violation` para estado inválido (mapa ou token inexistente, posição fora do mapa, monstro fora do compêndio, imagem que o Host não tem). Um `Intent` recusado não muda o estado nem o `rev`.

## 4. Sequência típica

```text
cliente                                  Host
  | -- Handshake ------------------------> |
  | <------------------- HandshakeAccept -- |
  | <--------------------- StateSnapshot -- |
  | -- Intent (token.move) --------------> |  valida -> rules-engine -> persiste
  | <---------------------- IntentResult -- |
  | <------------- StatePatch (broadcast) -- |
```

O mestre usa o mesmo fluxo via IPC local: o executor de sessão recebe o `Intent` dele exatamente como receberia de um cliente remoto.

## 5. `SessionState`

Estado da mesa (visão do mestre; a dos jogadores é filtrada pela seção 2.12). Os `StatePatch` apontam para estes caminhos (ex.: `/tokens/<id>/position`, `/chat/-`).

```json
{
  "campaign": { "id": "c9a0…", "name": "A Mina Perdida" },
  "players": {
    "b2e4…": { "displayName": "Ana", "role": "player", "connected": true }
  },
  "chat": [
    { "kind": "message", "id": "…", "at": 1763769600000, "authorId": "b2e4…", "text": "Olá!" },
    { "kind": "roll", "id": "…", "at": 1763769601000, "authorId": "b2e4…", "formula": "2d6+3", "label": "Dano", "visibility": "public",
      "rolls": [ { "sides": 6, "value": 4 }, { "sides": 6, "value": 2 } ], "total": 9 },
    { "kind": "hidden_roll", "id": "…", "at": 1763769602000, "authorId": "e7f1…" },
    { "kind": "ability_roll", "id": "…", "at": 1763769603000, "authorId": "b2e4…", "characterId": "h1…", "characterName": "Thorin",
      "sets": [ { "dice": [6, 1, 4, 3], "dropped": 1, "total": 13 }, "… seis conjuntos …" ] }
  ],
  "maps": {
    "m1…": { "id": "m1…", "name": "Caverna", "width": 30, "height": 20, "background": "9f86d081…", "cellPx": 70 }
  },
  "activeMapId": "m1…",
  "tokens": {
    "t1…": { "id": "t1…", "mapId": "m1…", "name": "Goblin 1", "position": { "x": 300, "y": 500 }, "size": "small",
      "monsterId": "goblin", "image": null, "ownerIds": [], "characterId": null, "hp": { "max": 7, "damage": 2, "temp": 0 } }
  },
  "characters": {
    "h1…": { "id": "h1…", "ownerId": "b2e4…", "name": "Thorin",
      "baseScores": { "method": "rolled", "scores": { "str": 16, "dex": 13, "con": 18, "int": 9, "wis": 13, "cha": 9 } },
      "rolledScores": [13, 16, 9, 18, 13, 9],
      "steps": [ { "kind": "species", "speciesId": "dwarf", "selections": [] } ],
      "inventory": { "currency": { "cp": 0, "sp": 0, "ep": 0, "gp": 15, "pp": 0 },
        "items": [ { "instanceId": "i1…", "itemId": "weapon_plus", "baseItemId": "longsword", "variantId": "plus_1", "quantity": 1, "equipped": true, "attuned": false } ] },
      "hp": { "damage": 4, "temp": 0 },
      "adjustments": [ { "id": "a1…", "name": "Bênção do Templo", "effects": [ { "type": "flat_bonus", "target": "ac", "value": 1 } ] } ] }
  }
}
```

| Campo         | Descrição |
|---------------|-----------|
| `campaign`    | Id e nome da campanha. |
| `players`     | Todos os jogadores que já entraram na sessão, por `playerId`, incluindo o mestre (`role: "gm"`). `connected` muda quando a conexão abre ou cai. |
| `chat`        | Log da sessão, em ordem. Só cresce: entradas novas entram com `add` em `/chat/-`. Tipos: `message`, `roll`, `hidden_roll` (seção 2.12), `feature_used` (característica usada: personagem, nome, ação, duração e notas), `scroll_check` (teste para ler um pergaminho: atributo, CD, d20 e sucesso), `item_charges` (cargas gastas ou devolvidas, última carga e item destruído, com o d20), `dawn` (cargas recuperadas ao amanhecer), `item_used` (item usado: personagem, item, unidades que restam, duração e texto), `d20_roll` (rolagem da ficha: alvo, dados, modificador e a conta, total, modo, crítico, fontes da Vantagem/Desvantagem, notas das regras do d20 e lembretes do que pode valer), `damage_roll` (dano de arma: grupos de dados por tipo, bônus, total, crítico), `attack_roll` (atacante (com `attackerTokenId`, o token, e `range`, `melee` ou `ranged`, quando se sabe; nota 0095), alvo, o d20, acerto e, no acerto, o dano com o que as defesas fizeram e o id da proposta; com arma da ficha, `weapon` com o personagem e a arma, `mastery` com a maestria, as notas e a ação de seguimento, e `masteryOf` no segundo ataque do Cleave; `spellOf` com o `spell_cast` e a parte, no ataque de magia; `rerollOf`, o ataque que errou e foi rolado de novo pelo Seeking Spell, nota 0110), `save_roll` (efeito, CD, dano rolado uma vez e, por alvo, o d20, o sucesso, o dano depois das defesas, as notas e o id da proposta; `masteryOf` quando vem do Topple, `spellOf` quando vem de uma magia; `against`, `declared` e `failure` (o que a falha faz: `impose`, `spell`, `item` ou `form` (nota 0124), como em `pendingSaves`, ou `zeroHp` no Undead Fortitude, nota 0094), para o Host refazer a conta, nota 0091), `mastery_damage` (dano do Graze: atacante, alvo, tipo, o modificador, o dano depois das defesas e o id da proposta), `trait_damage` (dano de um traço de monstro, nota 0094: o traço, o token e o nome do monstro, `of` com o `attack_roll` que o acertou (Corrosive Form), o grupo de dados rolado uma vez (e `more`, os outros tipos, nota 0097) e, por alvo, o dano depois das defesas e o id da proposta), `spell_damage` (dano direto de magia: `spellOf`, quem conjurou, o nome da parte e, por projétil, o alvo, os dados, o dano depois das defesas e o id da proposta), `spell_applied` (cura, condição ou bônus de magia aplicado direto: `spellOf`, quem conjurou, o nome da parte, a cura rolada (dados, total, `full`, `temporary`) e, por alvo, o que mudou), `inspiration_roll` (dado de inspiração somado a uma `d20_roll`: a entrada em `entryOf`, o personagem, o nome da característica, quem deu o dado, os dados, o valor, o total novo, `success` contra a CD numa salvaguarda que esperava, `effect` quando o uso rolou de novo ou virou 20, e as notas; secreta como a rolagem), `legendary_resistance` (decisão do mestre sobre uma falha: a entrada, o token, o nome, o efeito e se usou), `recharge_roll` (recarga de uma ação de monstro: o token, o nome, a ação, o 1d6 e o mínimo), `spell_effect_ended` (efeito de magia que saiu: `characterId` ou `tokenId`, o nome, o nome do efeito e o motivo `concentration` \| `removed` \| `duration` \| `replaced`), `damage_applied` (dano aplicado pelo mestre, com o valor proposto quando outro foi usado e as notas: caiu a 0 PV, dano massivo; `split`, o Split que o dano disparou, nota 0120), `monster_action` (efeito direto de uma ação de monstro, nota 0097: o token, o nome, a ação, o alvo, os PV temporários rolados, a cura e as notas), `monster_reaction` (reação de um monstro numa entrada, nota 0095: a entrada, o token, o nome, a ação, `target` com quem ela protegeu ou ajudou, `hit` com o acerto antes e depois e as notas; secreta como a de origem), `metamagic_roll` (Empowered Spell, nota 0110: a entrada em `entryOf`, o personagem, o nome da opção, cada dado rolado de novo (o projétil em `result`, o grupo, a posição, os lados, antes e depois), por alvo com proposta o dano antes e depois, e as notas), `roll_reaction` (uso na rolagem de outra criatura: a entrada e a parte, quem usou, os dados, o valor com o sinal, o total antes e depois e as notas; numa salvaguarda forçada, `target` com o alvo e o sucesso antes e depois, e `reroll` quando rolou de novo; secreta como a de origem; notas 0090 e 0091), `zero_hp` (decisão sobre um uso ao cair a 0 PV: o personagem, o uso, `used`, a salvaguarda com a CD e o resultado e os PV que ficou; nota 0089), `damage_reaction` (reação ao dano numa proposta: a proposta, o personagem, o token, o nome da reação, o dano antes e depois, a rolagem da redução, o tipo da Resistência e as notas; nota 0088) `ability_roll` (atributos rolados pelo Host: seis conjuntos de 4d6 com o índice do dado descartado e o total), `initiative_roll` (iniciativa rolada pelo Host: por token, o nome, o d20, o modificador, o total, o modo e as notas), `condition_changed` (alvo, a condição posta ou tirada ou o nível novo de Exaustão, e as notas: imune, morte no nível 6, fim da duração), `timed_effect` (efeito temporário que começou, foi usado ou terminou: tipo, atacante, alvo e, na Resistência, `damageType`), `death_save` (Salvaguarda contra a Morte rolada pelo Host: o personagem, o d20, o modificador, o total, o resultado `success` \| `failure` \| `two_failures` \| `revived`, o estado depois e as notas), `death_state` (mudança no estado das Salvaguardas contra a Morte fora da rolagem: o personagem, a causa `damage` \| `healing` \| `gm` \| `exhaustion`, o estado depois e as notas), `spell_cast` (magia conjurada: o personagem (`characterId`) ou o token do monstro (`tokenId`), o nome, a magia, o círculo, a forma (`slot` com o círculo do espaço, `pact`, `free` ou `ritual`), tempo de conjuração, alcance, duração, Concentração, o texto da magia e, na magia estruturada, `effect` com o atributo, a CD, o bônus de ataque, as partes calculadas e a `area`, notas 0098 e 0099; `metamagic`, as opções usadas, nota 0109; `overchannel`, o uso, o turno e o dano em quem conjurou, nota 0110; `summon`, as criaturas que a magia cria no círculo usado, com o `spellId`, nota 0119; `shape`, a forma que a magia dá, com o ND máximo calculado (ou `target`) e a CD da salvaguarda, notas 0121 e 0124), `form_changed` (a forma de um personagem ou de um monstro: o personagem ou o token (`tokenId`, nota 0124), o nome, a fonte, `started` \| `changed` \| `ended`, a forma, os PV temporários ganhos, o motivo do fim e as notas; nota 0121), `summoned` (criaturas invocadas: `entryOf` com o `spell_cast`, quem invocou, a fonte, os tokens e as notas; nota 0119), `summon_ended` (criatura invocada que saiu: o nome, a fonte e o motivo `dismissed` \| `zero_hp` \| `concentration` \| `replaced` \| `summoner_gone`; notas 0119 e 0120), `resource` (recurso gasto ou recuperado: o personagem, o nome do recurso, quantos usos e quantos restam do máximo), `spell_slot` (espaço de magia gasto, recuperado, convertido em pontos ou criado com eles: o personagem, o círculo ou `pact`, quantos restam e, na troca, `points`; nota 0109), `rest` (descanso que começou, terminou ou foi interrompido: o tipo, os personagens e as notas, como o que cada um recuperou), `hit_die` (Dado de Vida gasto: o personagem, o dado, o valor rolado, o modificador de Constituição e os PV recuperados), `concentration` (Concentração que começou (`started`), terminou (`ended`) ou resistiu ao dano sem salvaguarda (`kept`, Relentless Hunter): o personagem, a magia e, no fim, o motivo `replaced` \| `ended` \| `failed_save` \| `incapacitated` \| `dead`), `concentration_save` (salvaguarda de Constituição para manter a Concentração: o personagem, a magia, a CD, o d20, o modificador, o total, o sucesso e as notas), `turn_trigger` (lembretes e cura de turno de um combatente: o momento `initiative` \| `turn_start` \| `turn_end`, o token, o nome, e cada item com a fonte, o texto e, na cura, os PV recuperados) e `combat_event` (`started`, `round` com o número da rodada nova, ou `ended`). |
| `combat`      | Combate em andamento, ou `null`. `round` (a partir de 1), `turn` (índice do combatente da vez), `combatants` em ordem de turno (`tokenId` e `initiative`, `null` para quem não pode ver, seção 2.12; `follows`, o combatente depois de quem a criatura invocada age, nota 0119; `turnDamage`, o dano por tipo do turno nos monstros com membros decepáveis, nota 0120), `hiddenTurn` (só na visão de um jogador, na vez de um token oculto) e `effects`, os efeitos temporários das maestrias (`id`, `kind`: `sap`, `vex`, `slow`, `stunning`, `resistance` (este com `damageType`), desde a 66 `studied`, `steady`, `hamstring`, `staggering` e `sundering` (nota 0105), e desde a 67 `defended` (nota 0106), `sourceTokenId`, `targetTokenId`, `until`), e `usedReactions`, quem já usou a Reação (`characterId` ou, num monstro, `tokenId`; notas 0088 e 0095). Gravado na campanha. Condições com duração guardam `until: { at, tokenId, round }`. |
| `maps`        | Mapas por id. `width`/`height` em células; `background` é o SHA-256 da imagem, ou `null`; `cellPx` é o tamanho da célula em pixels da imagem de fundo, ou `null` (mapa sem fundo ou legado esticado); `scene3d` é o SHA-256 do documento JSON de um mapa 3D, ou `null` (mapa 2D); `fog` guarda a névoa de guerra do mapa (nota 0059): `manual` (bitset em base64 das células cobertas manualmente pelo mestre), `autoEnabled` (névoa automática por visão dos tokens), `visionFeet` (alcance padrão em pés, 5–300), `rememberExplored` (se os jogadores lembram das células já vistas) e `explored` (`playerId → bitset em base64` das células já vistas; filtrado por jogador na seção 2.12); `walls` guarda a lista de segmentos de oclusão e colisão do mapa (`id`, `x1`, `y1`, `x2`, `y2`, `kind`: `wall` \| `door` \| `window` \| `terrain_wall`, `open`, `locked`, `layer`: `surface` \| `interior`, `heightFeet?`, `source`: `manual` \| `baked_3d`); `lighting` guarda ambiente/horário (`environment`, `timeOfDay`, `ambientOverride`); `lights` guarda fontes de luz e zonas de escuridão mágica em tempo de execução (até 100); `propLightOverrides` guarda overrides em tempo de execução (`"off"` \| `"removed"`) de tochas/braseiros do `scene3d`. |
| `activeMapId` | Mapa exibido para todos, ou `null` antes do primeiro `map.create`. |
| `rest`        | Descanso em andamento, ou `null`: `kind` (`short` ou `long`) e `characterIds` (quem descansa). Gravado na campanha (nota 0050). |
| `templates`   | Gabaritos de área no mapa por id (nota 0099): o mapa, quem pôs, o nome, a área (`Area` do motor), o ponto `at` em quadrados, `fromTokenId`, a origem (`source`), os alvos propostos (`targets`) e se dura (`lasting`). Estado da sessão: não é gravado na campanha. |
| `targets`     | Alvos marcados por cada jogador (`playerId → tokenId[]`, nota 0122). Estado da sessão: não é gravado na campanha; filtrado na visão dos jogadores para expor apenas tokens visíveis. |
| `proposals`   | Danos propostos por ataques, por id, esperando o mestre (`entryId` do `attack_roll`, `save_roll`, `mastery_damage`, `spell_damage`, `trait_damage` ou do `spell_cast` com o dano do Overchannel em quem conjurou (nota 0110), alvo e valor). Estado da sessão: não é gravado na campanha. `parts` traz o dano por tipo (com `incoming`, o dano antes das defesas, para a absorção dos monstros, nota 0094) e `reaction`, a reação ao dano já usada (nota 0088). O mestre recebe todas; um jogador, as cuja rolagem de origem ele vê (não as de rolagens secretas nem contra tokens ocultos; notas 0088 e 0090). |
| `pendingInspirations` | Salvaguardas de personagens que falharam e esperam o dado de inspiração (nota 0080), por id: o personagem, o nome, a CD, o d20 rolado (modo, dados, natural, modificador, total e notas) e o que espera: `save` (as consequências, no formato de `pendingSaves`), `concentration` (a entrada e a magia) ou `death`. Todos recebem; não são gravadas na campanha. |
| `pendingZeroHp` | Personagens que caíram a 0 PV sem morrer e têm um uso para isso (nota 0089), por id: o personagem, as opções do momento da queda (`featureId`, `name`, `dc` da salvaguarda) e `restore`, os estados de característica que a queda encerrou. Todos recebem; não são gravados na campanha. |
| `pendingAttacks` | Ataques de personagem que erraram e esperam o dado de inspiração (nota 0079), por id: quem pediu e com que papel, o personagem, a arma, o alvo, a Vantagem declarada, o dano extra marcado, `use`, `damageType` e `mastery` (desde a 66), `cleaveOf` e o d20 rolado (modo, dados, natural, total e notas; o modo desde a 51). Todos recebem (só ataques públicos contra tokens visíveis); não são gravados na campanha. |
| `pendingSaves` | Falhas à espera da Resistência Lendária, por id: a entrada, o alvo e as consequências (dano na falha e no sucesso, condições da ação ou do item usado, magia, forma (`form`, nota 0124) ou Concentração). Só o mestre recebe; não são gravadas na campanha. |
| `tokens`      | Tokens por id. `image` é o SHA-256 da imagem, ou `null`. `characterId` é o personagem que o token representa, ou `null`. `conditions` são as condições do token (`active`: lista de `{ condition, until?, spell?, with? }`, sem repetir e sem Exaustão, com `until` nas durações por turno e `spell` (`{ characterId, spellId }`, ou `{ tokenId, spellId }` de um monstro) nas condições ligadas a uma magia; `exhaustion`: 0 a 6); num token de personagem, ficam vazias (valem as do personagem). `hp` são os PV próprios do token (`max`, `damage`, `temp`), ou `null` (token de personagem, token sem PV, ou monstro escondido deste jogador). `visionFeet` é o alcance de visão próprio do token em pés (5–300), ou `null` para usar o padrão do mapa (nota 0059). `uses` são os usos limitados gastos do monstro (`spent`, por id da ação ou traço) e se ele está no covil (`lair`). `concentration` é a magia em que o monstro se concentra (`spellId`, `name`), ou `null`. `hidden` (`boolean`) indica se o token está oculto dos jogadores pelo mestre (nota 0070). `dead` (`boolean`) indica se o token está marcado como morto (automático a 0 PV em monstros ou override manual do mestre; nota 0070). `summon` é a origem da criatura invocada (`by` com o `characterId` ou o `tokenId` de quem invocou, `source`, `key`, `concentration` com o `spellId`, `vanish`, `duration` e `withSummoner`, nota 0120), ou `null` (nota 0119). `shift` é a forma do Shape-Shift do monstro (`formId` e o `size` de antes, nota 0125), ou `null` (a forma verdadeira). `form` é a forma ativa do monstro (nota 0124): o bloco, a fonte, `keepMental`, a Concentração de quem conjurou, `endsWithoutTempHp`, `locked`, `takesType`, o `size` de antes e `fromSave`, ou `null`; com ela, o bloco da forma vale por cima do do monstro. |
| `characters`  | Personagens da campanha por id: dono (`ownerId`), nome e escolhas de construção. `baseScores` é `null` até os atributos serem definidos; `rolledScores` é `null` até o Host rolar, depois os seis totais (3 a 18). `steps` segue o `BuildStep` do motor. `inventory` segue o `Inventory` do motor (moedas e entradas com `instanceId`, item, item base, variante, quantidade, equipado, sintonizado, `chargesSpent`, as cargas gastas, e `spellId`, a magia de um pergaminho). `hp` guarda o dano sofrido e os PV temporários (o máximo vem da ficha). `adjustments` são os ajustes do mestre (id, nome e efeitos do catálogo), na ordem em que foram aplicados. `conditions` são as condições do personagem, no formato das do token (cada uma pode ter `endsOnDamage: { entryId }`, nota 0082, e `fromSave`, a `save_roll` cuja falha a impôs, nota 0091; `by`, o token do monstro cuja ação a impôs, como quem agarra, nota 0094; `swallowed`, engolido por ele, nota 0097). `deathSaves` são as Salvaguardas contra a Morte: sucessos e falhas (0 a 3), estável e morto. `concentration` é a magia em que o personagem se concentra (`{ spellId, name }`), ou `null`. `hitDiceSpent` são os Dados de Vida gastos, por tamanho do dado (`{ "10": 2 }`). `spellSlotsSpent` são os espaços de magia gastos: `byLevel` por círculo (`{ "1": 2 }`) e `pact`, os da Magia de Pacto. `resourcesSpent` são os usos gastos de cada recurso, pelo id (`{ "rage": 1, "lay_on_hands": 15 }`). `inspiration` é o dado de inspiração guardado (`{ dice, name, giverId, giverName }`), ou `null`. `marks` são os alvos marcados pelas características, pelo id da marca (`{ "quivering_palm": { tokenId, targetName } }`; nota 0085); as marcas de vários alvos levam o número depois do id (`gift_of_the_protectors_1`; nota 0112). `heroicInspiration`: se o personagem tem a Inspiração Heroica (nota 0112). `form`: a forma ativa (`monsterId`, `name`, `source` com `featureId` ou `spellId` e `entryId`, `sourceName`, `keepItems`, `keepMental`, `spells`, `concentration` com quem se concentra na magia (`characterId` ou `tokenId` e `spellId`, nota 0124), `vanishTempHp`, `endsWithoutTempHp`, `locked`, `takesType` e `fromSave`), ou `null` (notas 0121 e 0124). `portrait`: hash SHA-256 da imagem de retrato/token do personagem, ou `null`. |

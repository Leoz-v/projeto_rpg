# Protocolo de Rede (Host ↔ Cliente)

> **Contrato fechado.** Só existem as mensagens e os tipos de `Intent` descritos aqui e nos arquivos de [`protocol/`](protocol/). Para criar um novo, primeiro atualize o arquivo da área (e `PROTOCOL_VERSION`, se a mudança for incompatível) e só depois o código. Os schemas Zod em `src/shared/protocol/` devem seguir estes documentos exatamente.

- **Versão do protocolo:** `PROTOCOL_VERSION = 309`. O que mudou em cada versão está no [histórico](protocol/changelog.md). Mudou a versão? Atualize este número e acrescente uma linha lá; um teste confere os dois.
- **Transporte:** WebSocket (`ws://` na porta padrão `47820` sobre LAN ou rede virtual como Tailscale/ZeroTier; o cliente também aceita `https://` / `wss://` quando há túnel ou proxy TLS na frente do Host).
- **Formato:** um objeto JSON (UTF-8) por frame de texto. Frames binários não são usados.
- **Validação:** toda mensagem recebida, nos dois lados, passa pelo schema Zod antes de qualquer processamento. Mensagem inválida gera `Error` com `code: "invalid_message"` e é descartada. A conexão **não** cai por causa disso.
- **Tamanho máximo de frame:** 1 MiB. Assets maiores trafegam em `AssetChunk`; snapshots e patches maiores trafegam em `StateTransferChunk`. Um frame maior fecha a conexão com o código WebSocket `1009` (o limite é aplicado antes de ler a mensagem, sobre o tamanho descomprimido).
- **Compressão:** o Host aceita `permessage-deflate` (RFC 7692), sem contexto entre mensagens e só para mensagens a partir de 1 KiB. É negociada na abertura do WebSocket: quem não a oferece continua entrando, e o conteúdo das mensagens não muda ([nota 0268](decisions/0268-compressao-e-imagens.md)).
- **Lotação:** até 8 jogadores remotos conectados ao mesmo tempo por padrão. O mestre escolhe de 1 a 20 ao hospedar ([nota 0273](decisions/0273-maximo-de-jogadores.md)).

## Onde está cada parte

As seções mantêm os números usados nos comentários do código e nas notas de decisão. Leia só o arquivo da área em que vai mexer.

| Seção | Arquivo |
| --- | --- |
| 1. Envelope | este arquivo |
| 2. Mensagens (handshake, snapshots, patches, assets) e 2.12 Visibilidade | [`protocol/messages.md`](protocol/messages.md) |
| 3. Catálogo de `Intent` | a tabela abaixo |
| 4. Sequência típica | este arquivo |
| 5. `SessionState` | [`protocol/state.md`](protocol/state.md) |

| Arquivo | Assunto | `Intent` |
| --- | --- | --- |
| [`chat-and-dice.md`](protocol/chat-and-dice.md) | Sessão, chat, dados e rolagens | `session.*`, `chat.*`, `dice.*`, `roll.*` |
| [`maps.md`](protocol/maps.md) | Mapas, tokens, névoa, paredes, luzes e gabaritos | `map.*`, `pin.*`, `token.*`, `fog.*`, `wall.*`, `door.*`, `light.*`, `template.*` |
| [`characters.md`](protocol/characters.md) | Personagens, inventário, recursos e descansos | `character.*`, `journal.*`, `adjustment.*`, `inventory.*`, `container.*`, `item.*`, `resource.*`, `rest.*`, `craft.*` |
| [`combat.md`](protocol/combat.md) | Combate, ataques, dano, salvaguardas e condições | `combat.*`, `attack.*`, `save.*`, `damage.*`, `condition.*`, `hp.*`, `death.*` |
| [`spells.md`](protocol/spells.md) | Magias, espaços e concentração | `spell.*`, `spell_slot.*`, `concentration.*` |
| [`summons-and-forms.md`](protocol/summons-and-forms.md) | Invocações, divisão de monstros e formas | `summon.*`, `monster.split`, `form.*` |
| [`hazards.md`](protocol/hazards.md) | Armadilhas, perigos, maldições e contágios | `trap.*`, `hazard.*`, `affliction.*` |
| [`npcs.md`](protocol/npcs.md) | NPCs e monstros | `npc.*`, `monster.*` |
| [`campaign.md`](protocol/campaign.md) | Grupos, veículos, facções, bastiões, viagem e regras da campanha | `group.*`, `vehicle.*`, `faction.*`, `bastion.*`, `travel.*`, `homebrew_rules.*` |
| [`encounters.md`](protocol/encounters.md) | Encontros, tabelas aleatórias e tesouros | `encounter.*`, tabelas e sorteios |
| [`content.md`](protocol/content.md) | Conteúdo, homebrew e pacotes do Studio | `content.*`, `studio.*`, efeitos da campanha |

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

## 3. Catálogo de `Intent`

Cada `kind` tem schema próprio para `data`. Um `Intent` novo entra primeiro no documento da área e só depois no código.

Regras que valem para todas as áreas:

- **Coordenadas** em unidades lógicas de mundo (`1 célula = 5 ft = 100 unidades`), nunca pixels. `position` é o canto superior esquerdo do token, e o token inteiro precisa caber no mapa: `x + lado ≤ largura × 100` e `y + lado ≤ altura × 100`, em que `lado` é o espaço do tamanho da criatura em unidades (SRD 5.2.1 p. 14: Tiny 50, Small e Medium 100, Large 200, Huge 300, Gargantuan 400; `spaceSquares` do motor). Fora disso, o Host recusa com `rule_violation`.
- **Ids gerados pelo Host** (mapas, tokens, entradas do chat) são UUID.
- **Recusas** (`IntentResult` com `rejected`): `not_allowed` para permissão (jogador num `Intent` do mestre, token de outro jogador); `rule_violation` para estado inválido (mapa ou token inexistente, posição fora do mapa, monstro fora do compêndio, imagem que o Host não tem). Um `Intent` recusado não muda o estado nem o `rev`.

## 4. Sequência típica

```text
cliente                                  Host
  | -- Handshake ------------------------> |
  | <---------------- HandshakeChallenge -- |
  | -- HandshakeProof -------------------> |
  | <------------------- HandshakeAccept -- |
  | <--------------------- StateSnapshot -- |  (ou StateTransferChunk em partes)
  | -- Intent (token.move) --------------> |  valida -> rules-engine -> persiste
  | <---------------------- IntentResult -- |
  | <------------- StatePatch (broadcast) -- |
```

O mestre usa o mesmo fluxo via IPC local: o executor de sessão recebe o `Intent` dele exatamente como receberia de um cliente remoto.

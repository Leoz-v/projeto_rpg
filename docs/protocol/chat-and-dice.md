# Sessão, chat, dados e rolagens

Parte do [protocolo de rede](../network-protocol.md), seção 3. As regras gerais (coordenadas, ids e recusas) estão lá.

| `kind` | Fase ou versão | `data` | Quem pode |
| --- | --- | --- | --- |
| `session.resync`  | 2    | `{}` | todos |
| `chat.message`    | 2    | `{ text: string (1..2000, até 32000 para descrições) }` | todos |
| `chat.clear`      | 167  | `{}` | mestre |
| `dice.place` | 177 | `{ sides: 4/6/8/10/12/20/100, finish?: SharedDieFinish, effect?: SharedDieEffect }` | coloca um dado sem resultado; acabamento opcional desde 181 |
| `dice.restyle` | 181 | `{ id, expectedRevision, finish: SharedDieFinish }` | dono ou mestre; muda só o acabamento |
| `dice.effect` | 182 | `{ id, expectedRevision, effect: SharedDieEffect }` | dono ou mestre; escolhe um efeito da lista embutida |
| `dice.move` | 177 | `{ id, expectedRevision, position: { x, y } }` | dono ou mestre; confirma pose normalizada entre 0,05 e 0,95 |
| `dice.throw` | 177 | `{ id, expectedRevision, flick?: { position, direction } }` | dono ou mestre; Host calcula e publica a face; desde 178 aceita um gesto visual normalizado. |
| `dice.throw_group` | 179 | `{ dice: [{ id, expectedRevision }], launch?: { anchorId, flick } }` | valida 2–8 dados distintos e registra uma rolagem pública atômica |
| `dice.remove` | 177 | `{ id, expectedRevision }` | dono ou mestre; remove só o dado indicado |
| `dice.inline_roll` | 2 | `{ characterId, source, marker }`, com origem `{ kind: "spell", spellId }` ou `{ kind: "feature", featureId, sourceId?, sourceKind }` ou `{ kind: "inventory", instanceId, itemId }` | dono do personagem ou mestre |
| `dice.npc_spell_inline_roll` | 249 | `{ tokenId: string, spellId: string, actionId?: string, marker: string (1..240) }` | dono do token ou mestre |
| `dice.roll`       | 2    | `{ formula: StyledChatDiceFormula, label?: string, visibility: "public" \| "gm", interactive?: InteractiveDicePreference }` | todos |
| `roll.npc_d20` | 130 | `{ tokenId: string, target: NpcRollTarget, advantage?: boolean, disadvantage?: boolean, visibility: "public" \| "gm" }` | mestre e donos do token de monstro |
| `roll.request` | 176 | `{ previousId, characterIds, target, visibility }` com alvo `ability`, `skill` ou `save` | mestre |
| `roll.answer` | 176 | `{ requestId }` | jogador com pedido pendente |
| `roll.cancel` | 176 | `{ requestId }` | mestre |
| `roll.d20`        | 7    | `{ characterId: string, target: SheetRollTarget, advantage?: boolean, disadvantage?: boolean, visibility: "public" \| "gm" }` | dono e mestre |
| `roll.damage`     | 7    | `{ characterId: string, instanceId: string, critical?: boolean, versatile?: boolean, visibility: "public" \| "gm" }` | dono e mestre |

- **`dice.inline_roll`:** o Host verifica a ficha atual e procura o marcador na descrição da magia, característica ou cópia atual do item no inventário principal. `[[/r 1d6+2]]{Rótulo}` gera uma rolagem pública e `[[/gr 1d6]]` uma rolagem para quem rolou e o mestre. Não conjura, não usa o item, não gasta recursos e não transforma texto do chat em ações.
- **`dice.npc_spell_inline_roll` (249):** o Host confere o controle do token, resolve a magia e a ação de origem no bloco atual e procura o marcador na descrição publicada. Marcadores ausentes ou desatualizados são recusados. A fórmula e a visibilidade vêm da descrição, não do cliente. A rolagem não conjura nem gasta usos.
- **`dice.roll`:** o cliente manda só a fórmula, no formato de dados do motor (ex.: `2d6+3`, `1d20+1d4-1`), com até 100 caracteres e até 100 dados. Desde a versão 312 (nota 0401), cada dado pode ter de 1 a 100 lados, também em `dice.tray_roll_start` e nas rolagens das descrições; os que não têm forma 3D são rolados direto, sem arremesso na bandeja. O Host rola com o RNG do motor e publica o resultado no log via `StatePatch`.
- **`session.resync`:** responde `applied` com o `rev` atual, seguido de um `StateSnapshot` só para quem pediu.
- **Rolagens da ficha** (nota 0035): o Host calcula a ficha com o motor e rola com o RNG dele; o cliente só diz o que rolar.
  - **`SheetRollTarget`:** `{ kind: "ability", ability }`, `{ kind: "skill", skill }`, `{ kind: "tool", toolId, instanceId?: string, ability?: Ability, skill?: Skill }`, `{ kind: "save", ability }`, `{ kind: "initiative" }`, `{ kind: "death_save" }` ou `{ kind: "attack", instanceId }` (uma arma equipada da ficha).
  - **`roll.npc_d20`:** teste avulso de um token de monstro, autorizado pelo mestre ou controlador. `NpcRollTarget` aceita somente `{ kind: "ability" | "save", ability: Ability }`, `{ kind: "skill", skill: Skill }` ou `{ kind: "initiative" }`, e desde 259 `{ kind: "tool", toolId, ability?, skill? }`. Para ferramentas, valida treinamento declarado ou posse acessível; habilidade e perícia opcionais não são modificadores fornecidos pelo cliente. Aplica somente o maior multiplicador de proficiência, com Vantagem quando ambos os treinamentos são proficientes. O nome da ferramenta é registrado em `npc_d20_roll.label`. O Host resolve o bloco atual e os efeitos/condições, incluindo os bônus de salvaguarda do equipamento e auras pelo mesmo caminho de `save.force`. Não recebe modificador do cliente, CD nem alvo de combate. Publica `npc_d20_roll` (mesmos campos de dado, conta, modo, notas e lembretes da `d20_roll`, com `tokenId` e `actorName` em vez de `characterId` e `characterName`). Falhas/sucessos automáticos contra CD ficam como lembretes; não consome recursos de salvaguarda, não aplica efeitos nem altera a iniciativa do combate. A visibilidade secreta e o mascaramento de tokens ocultos são preservados.
  - **Pedidos de rolagem.** Em Sessão, o mestre seleciona de 1 a 50 fichas prontas, uma por jogador conectado. O Host aceita um pedido de cada vez e exige o `previousId` do último pedido (`null` no primeiro) para rejeitar reenvios. O mestre vê em `rollRequest` o ID, o alvo, a visibilidade e cada destinatário com `playerId`, `characterId` e estado `pending`, `rolled` ou `cancelled`. Tanto no snapshot quanto no patch, o jogador recebe apenas a própria pendência. Reconectar recupera o pedido enquanto o Host mantiver a sessão aberta.
  - **Resposta e cancelamento.** O Host valida a identidade e a pendência antes de rolar com a ficha atual, como em `roll.d20`. O mesmo patch inclui a entrada normal de chat e a baixa do pedido. Cancelar encerra as pendências e preserva as respostas. Excluir uma ficha cancela só a pendência dela. O pedido é temporário, as rolagens ficam no chat da campanha. `group.roll` continua independente.
  - **`roll.d20`:** para `ability`, usa o teste de atributo derivado (`checks[ability]`), sem uma perícia escolhida. Modificador, Vantagem/Desvantagem e regras do d20 (Halfling Luck, Reliable Talent…) vêm da ficha. `advantage`/`disadvantage` declaram uma circunstância que a ficha não sabe; elas se somam às da ficha e uma Vantagem e uma Desvantagem quaisquer se anulam. O resultado entra no chat como `d20_roll`. Crítico e falha crítica só em ataques. Para `tool`, o Host usa a ferramenta conhecida na ficha (inventário ou proficiência), seu atributo padrão ou o atributo indicado e a perícia relevante, quando indicada. O motor soma a maior proficiência aplicável uma vez e concede Vantagem se ambas forem proficientes; o cliente não envia bônus. Alvo fora da ficha (arma não equipada ou ferramenta desconhecida) ou personagem sem ficha recusam com `rule_violation`.
  - **`roll.damage`:** dano da arma equipada `instanceId`, com o bônus da ficha, o dano extra (Radiant Strikes) e o mínimo por dado (Great Weapon Fighting). `critical` rola os dados duas vezes; `versatile` usa o dado com as duas mãos. O resultado entra no chat como `damage_roll`.

## Complemento do contrato dos dados nativos (246)

Estas intenções declarativas seguem os schemas em src/shared/protocol/intents.ts, mesmo sem renderer gráfico. Não há resultado, estado de física, textura, macro ou código enviados na intenção do cliente. A face física e a pontuação do Host são distintas; projeções privadas omitem o que o jogador não pode ver.

| Intenção | Dados (campos opcionais com ?) | Autorização/resultado |
| --- | --- | --- |
| dice.roll | formula, label?, visibility, interactive? | Host resolve uma vez e filtra visibilidade |
| dice.actor_style / dice.actor_finish | target (characterId ou tokenId), scope e style ou finish (null remove) | dono ou mestre |
| dice.player_finish | finish ou null | próprio jogador |
| dice.term_save / dice.term_remove | CustomDiceTermSchema ou denomination | mestre; valores inteiros declarativos |
| dice.world_design_save / dice.world_design_remove | WorldDieDesignSchema ou alias | mestre; recursos visuais embutidos |
| dice.roll_effect / dice.roll_finish / dice.role_style | role, effect ou finish ou scope e style | mestre |
| dice.tray_effect / dice.tray_finish / dice.tray_access / dice.interactive_policy | effect, finish, access ou policy | mestre |
| dice.place | sides, finish?, effect? | respeita acesso e limite da bandeja |
| dice.restyle / dice.effect / dice.move / dice.remove / dice.throw | id, expectedRevision, acabamento/efeito/posição/gesto quando aplicável | dono ou mestre; revisão atual obrigatória |
| dice.throw_group | dice (2–8 identidades), launch? | valida todos antes de rolar; resultado público atômico |
| dice.tray_roll_start | formula, label?, interactive? | solicitação pública; resolve uma vez, aguarda apresentação |
| dice.tray_roll_throw / dice.tray_roll_parked | id, slot, flick? e allRemaining? ou dice e launch? | autor; apresenta faces já resolvidas, não rola novamente |
| dice.tray_roll_finish | id | encerra apresentação pendente; autor ou mestre podem encerrar |
| dice.inline_roll | characterId, source, marker | dono ou mestre; valida marcador atual sem gastar recursos |
| dice.npc_spell_inline_roll | tokenId, spellId, actionId?, marker | dono ou mestre; valida a magia e o marcador atuais sem gastar usos |
| roll.manual_prepare | requestId, characterId, target, advantage?, disadvantage?, visibility | prepara teste de ficha sem RNG |
| roll.manual_attack_prepare / roll.manual_damage_prepare / roll.manual_hit_die_prepare | requestId + dados da ação correspondente | prepara ação sem gastar/rolar |
| roll.manual_throw / roll.manual_cancel | requestId, flick? (só throw) | revalida e executa uma vez ao soltar; cancelar não gasta |

A espera visual local não bloqueia o estado da campanha; o Host grava termos reais quando disponíveis (sides, count, total, face, kept/discarded/rerolled, sinal e modificadores). Não há reconstrução de faces por texto ou total legado. A origem de cada efeito mantém a projeção de visibilidade. A migração gráfica não muda estas regras nem a versão do protocolo.

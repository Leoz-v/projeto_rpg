# Encontros, tabelas aleatórias e tesouros

Parte do [protocolo de rede](../network-protocol.md), seção 3. As regras gerais (coordenadas, ids e recusas) estão lá.

Encontros salvos (119): registros e saque exclusivos do mestre. `encounter.create/update/remove/start`, `encounter.loot.add/remove/currency`, `encounter.transfer/coins`. Revisão obrigatória em alterações; iniciar usa tokens vivos do mapa ativo no motor de iniciativa. Saque é arbitrado pelo mestre, transferências atômicas para personagens. Clientes jogadores não recebem registros.

`encounter.coins.split` recebe `{ encounterId, expectedRevision, characterIds }` do mestre fora de combate. O Host divide cada denominação por 1 a 50 personagens distintos, sem conversão, e deixa o resto no saque. A distribuição incrementa a revisão do encontro uma vez. Revisão desatualizada, personagem ausente ou transformado, saldo acima do limite ou cota vazia recusam toda a operação.

Modelos reutilizáveis (169, nota 0244): `SavedEncounter` aceita `blueprint?` com `variants` (1–6, nomes únicos). Cada variante contém `name`, `enemies` e `loot`. Cada grupo de inimigos contém `monsterId`, `min` (0–50), `positions` (1–50 pontos relativos em unidades de mundo, x/y inteiros não negativos; quantidade máxima = comprimento da lista), `equipment` (até 20 entradas). A soma das posições não excede 50; pelo menos um grupo tem mínimo positivo. Equipamento e saque usam `itemId`, `quantity` (1–9999), `baseItemId?`, `variantId?`, `spellId?`; equipamento aceita `equipped?`, saque tem `chance` (0–100 inteiro, até 50 entradas por variante). Nomes têm até 100 caracteres. `encounter.blueprint.save` recebe `{ encounterId, expectedRevision, blueprint }`; `encounter.instantiate` recebe `{ encounterId, expectedRevision, mapId, variant, origin, hidden? }`. Com `hidden: true`, os tokens nascem ocultos. `encounter.reveal` recebe `{ encounterId, expectedRevision }` e revela os tokens ocultos da lista salva de uma vez, respeitando a visão normal de cada jogador. Na instanciação, `variant` é o nome e `origin` é um ponto em unidades de mundo. Só o mestre pode executar. O Host sorteia quantidades uniformes e chances independentes, valida compêndio, limites e posições, cria tokens e inventários novos e grava outro encontro numa alteração atômica. O modelo original não muda; combate é iniciado separadamente. Desde 280, grupos aceitam quantityFormula? (dados numéricos do DiceSchema, até 50 dados, termos limitados, mínimo e máximo matemáticos iguais a min e positions.length). A variante aceita rolledQuantities? (um total por grupo, dentro dos limites), preenchido exclusivamente pelo Host: encounter.blueprint.roll_quantities recebe { encounterId, expectedRevision, variant }; salvar o modelo invalida as pré-rolagens. Instanciar usa a pré-rolagem existente, senão rola no Host. encounter.portrait recebe { encounterId, expectedRevision, image: SHA256 | null }; a imagem independente opcional de SavedEncounter é privada do mestre, verificada como asset, e é herdada pelas instâncias. O campo opcional é persistido no JSON de encontros existente; registros antigos continuam válidos.

## Tabelas aleatórias (275, nota 0324)

O estado `rollTables` (ausente até o primeiro uso) é um registro por UUID: `{ id, revision, table }`. `table` segue o `RandomTableSchema`: `{ name, dice, rows }`, com até 200 faixas `{ min, max, results }` sem sobreposição e de um a oito resultados cada:

- `{ kind: 'text', text }`
- `{ kind: 'creature', name, monsterId?, count }`
- `{ kind: 'item', name, itemId?, variantId?, count }`
- `{ kind: 'coins', coin, amount, times? }`
- `{ kind: 'table', tableId, count }`

`dice`, `count` e `amount` são expressões com até 20 dados por termo e fixos até 1.000. Sem `monsterId` ou `itemId`, o resultado sai como texto. Limites: 200 tabelas e 1.000.000 de caracteres JSON.

- `roll_table.create` (`{ table }`) e `roll_table.update` (`{ id, expectedRevision, table }`): o nome não se repete, e as tabelas citadas precisam existir.
- `roll_table.remove` (`{ id, expectedRevision }`): recusado enquanto outra tabela a cita.
- `roll_table.import` (`{ tables: [{ ref, table }] }`): `ref` é o id de origem, usado só para refazer as citações dentro do lote. Entram todas ou nenhuma, com ids novos; um nome repetido ganha `(2)`.
- `roll_table.roll` (`{ id, visibility }`): o Host rola a tabela, as quantidades e as tabelas citadas (até 5 níveis e 40 rolagens) e grava uma entrada `roll` com `tableResult`, uma linha por resultado.

Todas são exclusivas do mestre. Os jogadores nunca recebem `rollTables`, nem no snapshot nem nos patches.

## Tesouros (279, nota 0328)

Um item pronto é `{ itemId, variantId?, baseItemId?, spellId?, quantity }`, com tudo o que o inventário exige; as moedas são `{ cp, sp, ep, gp, pp }`.

- `treasure.generate` (`{ party, size }`): somente mestre. `party` como em `encounter.generate`; `size` é `pocket`, `small` ou `large`. Grava a entrada `treasure_generated`: `{ request, coins, items }`, com `name` em cada item. Os jogadores recebem no lugar um `hidden_roll` com `silent: true`.
- `treasure.give` (`{ target, coins, items }`): somente mestre. `target` é `{ encounterId, expectedRevision }` ou `{ characterId }` (fora de combate e de transformação). Até 50 itens, tudo ou nada; itens com cargas entram em cópias separadas.

O `tableOutcome` de uma rolagem de tabela ganha `items?` e `coins?`, presentes quando ela dá algum item do compêndio ou moeda.

## Sorteio de encontros (278, nota 0327)

- `encounter.generate` (`{ party, difficulty, environment?, creatureType?, minCr?, maxCr? }`): somente mestre. `party` é `{ characterIds }` ou `{ count, level }`; `difficulty` é `low`, `moderate` ou `high`. O Host sorteia pelo orçamento de XP e grava a entrada `encounter_generated`: `{ request, xp, onTarget, creatures: [{ monsterId, name, count }] }`, com até três blocos. `onTarget: false` avisa que o filtro não alcançou a dificuldade. Os jogadores recebem no lugar um `hidden_roll` com `silent: true`.
- `monster_environments.set` (`{ monsterId, environments }`): somente mestre. Troca os ambientes da criatura nesta campanha; `null` volta à sugestão do app e a lista vazia a tira de todos.

O estado `monsterEnvironments` (ausente até o primeiro uso, até 2.000 criaturas) é um registro de id de criatura para a lista de ambientes. Os jogadores nunca o recebem.

## Encontros a partir das tabelas (277, nota 0326)

`RandomTableSchema` aceita `environments?` (lista sem repetição de `arctic`, `coast`, `desert`, `forest`, `grassland`, `hill`, `mountain`, `swamp`, `underground`, `underwater`, `ruins`, `road`, `urban` e `planar`) e `levels?` (`{ min, max }`, de 1 a 20). Servem só para filtrar.

A entrada `roll` de uma tabela da campanha traz `tableOutcome?`: `{ tableId, creatures: [{ monsterId, count }] }`, com as criaturas do compêndio somadas por bloco (até 50 blocos), inclusive as das tabelas citadas. O Host o retira do que envia aos jogadores, mesmo numa rolagem pública.

- `encounter.deploy` (`{ name, description, mapId, origin, hidden, creatures: [{ monsterId, count }] }`): somente mestre, fora de combate. Até 50 criaturas no total, sem bloco repetido. O Host cria os tokens nas células livres mais próximas de `origin` (até 40 células de distância) e um encontro salvo com eles, tudo ou nada. Não inicia o combate.

## Preparação pela ficha de encontro (281, nota 0332)

Além de tokenIds e surprisedTokenIds, combat.prepare aceita preRoll? (booleano), hiddenTokenIds? (subconjunto único dos tokens) e events? (lista de dados de combat.add_event). Ao preparar, o Host valida todos os assets, respeita o limite total de 50 combatentes, cria eventos sem token no mapa e aplica flags do carrossel antes da publicação. Com preRoll, o mesmo motor de iniciativa rola e registra os resultados no chat, mas a rodada não começa até combat.begin. Sem preRoll, os tokens aguardam suas iniciativas normalmente. Eventos recebem iniciativa explícita; sua duração começa na rodada 1. Ocultar no carrossel não oculta o token no mapa e as rolagens seguem as regras existentes de visibilidade do chat.

## Planos persistentes de combate (282, nota 0333)

SavedEncounter e as variantes aceitam combatPlan? = { members, events }. Cada membro contém key (UUID do token ou índice grupo:posição), include, surprised, hidden, initiative? = { total, modifier, source: "roll" | "manual" }. Eventos usam combat.add_event. encounter.plan.save recebe { encounterId, expectedRevision, variant?, members, events, preRoll? }; os membros do pedido aceitam manualInitiative? (inteiro ou null para limpar), nunca um resultado rolado pelo cliente. PreRoll resolve quantidades pendentes e rola membros incluídos no Host; não cria tokens nem começa combate. A colocação remapeia os membros aos novos UUIDs e copia eventos; encounter.plan.prepare recebe { encounterId, expectedRevision, preRoll? } e prepara os tokens com iniciativas salvas, rolando apenas os pendentes se solicitado. encounter.start com plano respeita a seleção e os eventos. A edição de surpresa invalida a rolagem anterior; novas quantidades invalidam rolagens da variante. Mudanças da composição invalidam escolhas por posição, mas preservam eventos da variante com mesmo nome. Planos são privados do mestre. Antes da colocação, nenhum efeito espacial é presumido.

## PV de membros planejados (283, nota 0334)

A variante aceita preparedHp? = lista de { row, slot, max } (até 50 posições únicas da composição, PV entre 1 e MAX_HIT_POINTS), gravada exclusivamente pelo Host. encounter.blueprint.roll_hp recebe { encounterId, expectedRevision, variant, row, mode: "roll" | "average" }. Rolar resolve quantidades pendentes, rola a fórmula publicada de cada criatura efetiva e registra as rolagens no chat privado do mestre; não cria tokens. Aplicar média limpa os resultados do grupo. Ao colocar, cada token recebe o próprio máximo preparado; os demais usam a média publicada. Alterar a composição ou rerrolar quantidades invalida os PV preparados; salvar a mesma composição conserva-os. O bloco do compêndio não muda. Para tokens colocados, monster.hp_reset mantém as garantias originais.

## Alterar quantidade do saque (284, nota 0335)

encounter.loot.update recebe { encounterId, expectedRevision, instanceId, expectedQuantity, quantity }. Só o mestre altera a quantidade de uma entrada existente; ambas as quantidades são inteiros positivos dentro do limite de itens. O Host rejeita revisão ou quantidade desatualizada, itens inválidos e pilhas de itens com cargas. Não altera o ID, variante, magia, cargas, inventários de personagens ou outros encontros. Transferências, remoção, moedas e divisão conservam seus contratos existentes.

## Resumo e descrição de encontro (285, nota 0336)

SavedEncounter recebe summary? (texto até 1.000 caracteres, ausente em campanhas antigas).
encounter.description ({ encounterId, expectedRevision, summary, description }) altera apenas os dois textos privados e a revisão, com descrição até 4.000 caracteres. Apenas o mestre; a filtragem de encontros não muda. Instanciar modelo copia ambos os textos. Não há alteração de XP nem de inventário.

## Marcadores vinculados de encontro (286, nota 0340)

encounter.plan.placeholders ({ encounterId, expectedRevision, variant, memberKeys? }) exclusivamente do mestre cria reservas por posição incluída (chaves linha:posição; ausência seleciona todas ainda não reservadas). Quantidades de variante precisam estar determinadas. Host resolve a criatura e iniciativa. Combatant.placeholder? ({ encounterId, variant, row, slot, monsterId }) existe somente no Host em combatente event permanente sem token; removido de snapshots e patches de jogadores. A iniciativa do marcador segue a política de compartilhamento de NPC. encounter.instantiate durante combate é permitido somente para reservas do modelo/variante no mapa ativo; troca o id da reserva pelo token real mantendo ordem, turno, iniciativa e modificador.

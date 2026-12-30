# Grupos, veículos, facções, bastiões, viagem e regras da campanha

Parte do [protocolo de rede](../network-protocol.md), seção 3. As regras gerais (coordenadas, ids e recusas) estão lá.

| `kind` | Fase ou versão | `data` | Quem pode |
| --- | --- | --- | --- |
| `group.create` | 3 | `{ name, description, memberIds }` | mestre |
| `group.update` | 3 | `{ groupId, expectedRevision, name, description, memberIds }` | mestre |
| `group.remove` | 3 | `{ groupId, expectedRevision }` | mestre |
| `group.transfer` / `group.coins` | 3 | transferência atômica entre membro e estoque, com quantidade e revisão esperadas | mestre |
| `group.rest` | 3 | `{ groupId, expectedRevision, kind }` | mestre |
| `group.roll` | 3 | `{ groupId, expectedRevision, memberIds, target, mode, visibility }`; `target` é `ability`, `save` ou `skill`; IDs únicos, não vazios, até 50, todos membros atuais com ficha; `mode`: `normal`, `advantage`, `disadvantage`; publica uma entrada `d20_roll` por membro na mesma mudança, sem rolagem no cliente | mestre |

- **Viagem** (nota 0134, versão 91), só o mestre; o estado fica em `travel` (seção 5):
  - **`travel.set`:** `{ travel }` começa ou muda a etapa: `terrainId`, `mode` (`{ kind: "pace", pace }`, `{ kind: "speed", pace, speed }` ou `{ kind: "vessel", itemId }`), `road`, `flying`, `slower`, `gear`, `highAltitude` e `characterIds`. O Host confere o ritmo máximo do terreno (`rule_violation` com o motivo) e, no navio, põe o nome e as milhas por hora do equipamento. Mudar a etapa mantém o dia corrente. `travel: null` acaba. Publica `travel` (`started`, `changed` ou `ended`).
  - **`travel.advance`:** `{ hours, gallop? }` passa horas no dia (até 24). Depois da 8ª hora contada (em grande altitude, cada hora conta 2), uma por vez: cada hora contada rola a salvaguarda de CON (CD 10 + as horas passadas de 8; `failure.exhaustion`) de quem viaja e tem token, e a falha dá 1 nível de Exaustão. No navio, sem salvaguarda. `gallop` (no ritmo, uma hora) dobra a distância daquela hora. Publica `travel` (`advanced`) com as milhas.
  - **`travel.roll`:** `{ roll, characterIds? }` rola a distância do encontro (`encounter`: os dados do terreno × 10 ft) ou o teste do terreno (`forage` e `navigate`: Sabedoria (Sobrevivência); `search`: Sabedoria (Percepção)) de quem viaja, ou dos marcados, contra a CD do terreno e com o ritmo. Publica `travel` (`encounter` ou `check`, com `checks`).
  - **O ritmo nos testes:** num `roll.d20` de perícia de quem viaja, o ritmo dá Vantagem ou Desvantagem com o nome "Ritmo … da viagem".
  - **No `items.dawn`,** começa outro dia: as horas, as contadas e as de galope voltam a 0. Um `character.remove` tira o personagem da viagem; o último acaba com ela.

Grupos (protocolo 110, nota 0161): `groups` registra grupos, membros, revisão e estoque coletivo. Dados públicos da mesa, alterações exclusivas do mestre; descanso usa membros atuais e o fluxo de descanso existente. Transferências de itens/moedas preservam as cópias e validam revisão e saldo.

Veículos (protocolo 111, nota 0162): `vehicles` contém registros públicos; `vehicle.create`, `vehicle.update`, `vehicle.remove`, `vehicle.hp`, `vehicle.transfer` e `vehicle.coins` são exclusivos do mestre. Alterações exigem revisão esperada. `travel.set` aceita `vehicleId` opcional para viagens de navio; o Host confere o modelo, ocupantes, tripulação, PV e carga antes de iniciar/avançar. O modo sem veículo continua disponível.

Facções (protocolo 112, nota 0163): `factions` registra facções públicas com membros, patentes, renome e relações recíprocas. `faction.create` recebe nome, lema, descrição e membros; `faction.update` e `faction.remove` exigem `factionId` e `expectedRevision`. `faction.relation` exige `otherId`, `otherExpectedRevision` e `relation` (`allied`, `neutral`, `hostile` ou `null` para remover). Todos os intents são exclusivos do mestre. Relações são atualizadas nas duas facções atomicamente. Remoção de personagem ou facção limpa referências.

Bastiões (protocolo 113, nota 0164): `bastions` registra um bastião por personagem. `bastion.create/update/remove/build/facility.update/facility.remove/turn` exigem mestre; `bastion.order` aceita dono ou mestre. Toda mutação de registro existente exige `expectedRevision`. Construção debita custo em ouro da bolsa principal usando o motor de moedas. Turno de sete dias avança obras, exige resultado textual de cada ordem ativa e guarda os últimos 12 turnos. Efeitos de instalações e eventos são arbitrados pelo mestre, não simulados.

Catálogo de bastiões (protocolo 114, nota 0165): `bastionCatalog` armazena modelos públicos definidos pelo mestre. `bastion.template.create/update/remove` e `bastion.build.template` são exclusivos do mestre. A instalação mantém cópia imutável do modelo, verifica nível e limite de especiais; ordens automáticas geram ouro, defensores ou item mundano simples, ou exigem resultado manual. Custos e recompensas são aplicados atomicamente no turno; falhas rejeitam todo o turno.

Privacidade de facções (116): `visibility` opcional (`public`, `members`, `gm`), `memberVisibility` opcional (`all`, `self`). Ausentes preservam comportamento público. O Host filtra snapshots e substitui o registro de facções pela visão autorizada em patches, omitindo relações com facções invisíveis. Mudança de dono/membro recalcula a visão; dados anteriormente recebidos não são recuperáveis.

Preferências visuais sincronizáveis (117): `preferences.sheet.save` grava apenas o perfil do emissor, com revisão esperada. `sheetPreferences` é filtrado ao próprio jogador; o mestre possui o estado autoritativo. Salvamento e carregamento explícitos; não inclui dados privados, controles de autoridade, temas personalizados ou regras.

## Regras homebrew da campanha (307, nota 0384)

`SessionState` recebe `homebrewRules?` (opcional; ausente equivale aos padrões do SRD 5.2.1), sincronizado com todos os jogadores da mesa e persistido em `campaign.homebrew_rules_json`:
- `criticalHit` (`srd` | `max_plus_roll` | `double_rolled_dice` | `double_total` | `max_all`) e `criticalHitAppliesToMonsters` (booleano).
- `zeroHpExhaustion` (`off` | `always` | `combat_only`) e `zeroHpExhaustionAppliesToNpcs` (booleano). `PendingZeroHp` recebe `exhaustionAdded?` para reverter o nível de Exaustão caso o personagem evite cair a 0 PV via característica (ex.: Relentless Endurance).
- `spellMaterials` (`srd` | `priced_only` | `priced_consumed_only` | `none`).
- `healingPotions` (`srd` | `bonus_roll_action_max` | `always_max`). `item.use` e `npc.inventory` (`use.heal`) aceitam `potionAction?: 'bonus' | 'action'`.
- `flanking` (`off` | `advantage` | `bonus_2` | `bonus_1`), `flankingRequiresOppositeSides`, `flankingAppliesToMonsters` e `flankingBlockedWhenFlanked`.

`homebrew_rules.configure` (exclusivo do mestre) recebe o objeto completo validado por `HomebrewRulesSchema` e atualiza `/homebrewRules`.

# Catálogo de Efeitos

> **Contrato fechado.** O motor de regras (`packages/rules-engine`) só interpreta os tipos de efeito listados aqui. Para criar um novo, primeiro atualize este documento e só depois o schema Zod em `packages/rules-engine/src/schemas/effect.ts`, o interpretador e os testes.

Efeitos são dados declarativos concedidos por **fontes**: espécie, antecedente, classe/subclasse por nível, talento, item (equipado ou sintonizado), condição ou ajuste do mestre. Fontes declaram efeitos; o motor nunca recebe valores finais prontos.

## 1. Campos comuns

Todo efeito tem:

| Campo   | Tipo              | Descrição |
|---------|-------------------|-----------|
| `type`  | string (enum)     | Um dos tipos da seção 3. |
| `when`  | `Predicate`?      | Condição para o efeito valer (seção 2). Sem `when`, vale sempre que a fonte está ativa. |
| `note`  | string?           | Texto livre exibido na UI (pt-BR). Não tem efeito mecânico. |

A **fonte** (de onde veio o efeito) não fica no efeito: o motor a anota ao coletar os efeitos, para mostrar a origem de cada valor na ficha ("+1 CA — Anel de Proteção").

### Quando uma fonte está ativa

| Fonte                       | Ativa quando |
|-----------------------------|--------------|
| Espécie, antecedente, talento, classe | Sempre (a partir do nível que a concede). |
| Item                        | Conforme o item declara: `carried`, `equipped` ou `attuned`. |
| Condição                    | Enquanto a condição está aplicada à criatura. |
| Ajuste do mestre            | Enquanto o ajuste existe. |
| Efeito de magia (ajuste ligado à magia, nota 0060) | Enquanto existe: sai quando a Concentração de quem conjurou na magia acaba, ou quando o dono do personagem ou o mestre o encerra. |

## 2. Predicados (`when`)

Lista fechada. Um `when` é um objeto com **uma** destas chaves; para combinar, use `all` ou `any`.

| Predicado                       | Verdadeiro quando |
|---------------------------------|-------------------|
| `{ "wearingArmor": false }`     | Não veste armadura (`true` = veste qualquer armadura). |
| `{ "armorCategory": "heavy" }`  | Veste armadura da categoria `light` \| `medium` \| `heavy`. |
| `{ "wieldingShield": true }`    | Empunha (ou não) um escudo. |
| `{ "attackKind": "melee" }`     | Rolagem de ataque/dano `melee` \| `ranged` \| `spell`. |
| `{ "weaponProperty": "finesse" }` | A arma usada tem a propriedade. |
| `{ "against": { "condition": "poisoned" } }` | A rolagem é para evitar ou encerrar a condição (salvaguarda ou teste de atributo). |
| `{ "against": { "source": "spell" } }` | A rolagem é contra uma magia ("saving throws against spells"). |
| `{ "against": { "source": "magic" } }` | A rolagem é contra uma magia **ou** outro efeito mágico ("against spells and other magical effects"). Uma rolagem contra magia satisfaz os dois. |
| `{ "against": { "concentration": true } }` | A rolagem é a salvaguarda de Constituição para manter a Concentração (nota 0045). Ex.: Eldritch Mind. |
| `{ "weaponCategory": "simple" }` | A arma usada é da categoria `simple` \| `martial`. |
| `{ "weaponId": "longbow" }` | A arma usada é este item do compêndio (numa arma mágica, o item base). Ex.: Bracers of Archery, "+2 de dano com Longbow e Shortbow". |
| `{ "twoHanded": true }` | A arma é empunhada com as duas mãos, como ela permite: propriedade Two-Handed, ou Versatile usada com as duas mãos (Great Weapon Fighting). |
| `{ "species": "dwarf" }` | A espécie do personagem é esta (id do compêndio). Ex.: Belt of Dwarvenkind, "if you aren't a dwarf", com `not`. Criaturas sem espécie (monstros) nunca satisfazem. |
| `{ "hasCondition": "incapacitated" }` | A criatura está com a condição (ex.: "a aura fica inativa enquanto você está Incapacitado"). |
| `{ "bloodied": true }` | A criatura está Sangrando: metade dos PV ou menos (Bloodied Frenzy; nota 0093). Sem PV conhecidos (a ficha estática), desconhecido. |
| `{ "targetInjured": true }` | O alvo do ataque já perdeu PV, "doesn't have all its Hit Points" (Blood Frenzy). |
| `{ "allyNearTarget": true }` | Um aliado de quem ataca (o mesmo lado da mesa), sem estar Incapacitado, a até 5 ft do alvo, pelo mapa (Pack Tactics). |
| `{ "attackRange": "ranged" }` | O ataque é `melee` \| `ranged`, também num ataque de magia (Reflective Carapace). |
| `{ "attackAbility": "str" }` | A jogada de ataque com arma usa este atributo (Reckless Attack: Vantagem nos ataques com Força; nota 0105). |
| `{ "not": { … } }` | O predicado interno é falso. |
| `{ "all": [ … ] }`              | Todos os predicados são verdadeiros. |
| `{ "any": [ … ] }`              | Pelo menos um é verdadeiro. |

**Predicados de contexto** (`attackKind`, `weaponProperty`, `weaponCategory`, `weaponId`, `twoHanded`, `against`, `targetInjured`, `allyNearTarget`, `attackRange`, `attackAbility`) só têm valor durante uma rolagem concreta; os do alvo, só quando o Host sabe (PV conhecidos, os dois tokens no mapa). Fora dela (ficha estática), o motor os trata como *desconhecidos*, com lógica de três valores: `all` é falso se algum for falso e desconhecido se algum for desconhecido; `any` é verdadeiro se algum for verdadeiro e desconhecido se algum for desconhecido; `not` de desconhecido é desconhecido. Um efeito de vantagem/desvantagem com `when` desconhecido aparece como lembrete (`situational`); bônus planos com `when` desconhecido não entram no total.

## 3. Tipos de efeito

### 3.1 `flat_bonus`

Soma um valor a um alvo numérico.

```json
{ "type": "flat_bonus", "target": "ac", "value": 1 }
{ "type": "flat_bonus", "target": "speed.walk", "value": 10, "when": { "armorCategory": "heavy" } }
{ "type": "flat_bonus", "target": "hp_max", "value": { "perLevel": 1 } }
```

- `value`: inteiro (pode ser negativo) ou valor derivado:
  - `{ "ability": "con" }`: o modificador; com `"min": 1`, nunca menos que isso ("bônus igual ao seu modificador de SAB, mínimo +1");
  - `{ "proficiency": 1 }`: multiplicador do bônus de proficiência;
  - `{ "perLevel": n }`: n × o nível **na escala da fonte**. Para espécie, antecedente, talento, item e ajuste do mestre é o nível de personagem; para classe e subclasse, o nível naquela classe (ex.: Draconic Resilience, +1 PV por nível de Feiticeiro).
- `target` (lista fechada): `ac`, `initiative`, `hp_max`, `speed.walk`, `speed.fly`, `speed.swim`, `speed.climb`, `speed.burrow`, `attack.<melee|ranged|spell>`, `damage.<melee|ranged|spell>`, `save.<ability>`, `save.all`, `check.<ability>`, `skill.<skill>`, `passive.<skill>`, `spell_save_dc`, `attunement_slots` (soma ao limite de 3 itens sintonizados; ex.: Use Magic Device do Ladrão), `attack.weapon` e `damage.weapon` (só nos ataques com a arma que carrega o efeito; ex.: Weapon, +1, Dwarven Thrower), `proficiency_bonus` (soma ao bônus de proficiência; só valor inteiro; ex.: Ioun Stone of Mastery).
- `<ability>`: `str`, `dex`, `con`, `int`, `wis`, `cha`. `<skill>`: as 18 perícias do SRD em inglês, em `snake_case` (ex.: `sleight_of_hand`).
- Bônus de mesmo alvo se **somam**.
- `attack.weapon` e `damage.weapon` só valem em itens: o bônus entra no ataque da arma daquela entrada do inventário (a arma mágica com o seu item base), e em nenhuma outra.

### 3.2 `set_base_ac`

Fórmula base de Classe de Armadura.

```json
{ "type": "set_base_ac", "base": 11, "abilities": ["dex"] }
{ "type": "set_base_ac", "base": 14, "abilities": ["dex"], "dexCap": 2 }
{ "type": "set_base_ac", "base": 10, "abilities": ["dex", "con"], "when": { "wearingArmor": false } }
```

- CA base = `base` + soma dos modificadores de `abilities` (o de DEX limitado a `dexCap`, se houver).
- **Não se acumulam:** entre todas as fórmulas ativas, vale a de **maior** resultado. Depois somam-se o escudo (+2, declarado pelo item como `flat_bonus` em `ac`) e os demais `flat_bonus` em `ac`.
- Sem nenhuma fórmula ativa, vale a padrão: `10 + DEX`.

### 3.3 `advantage` / `disadvantage`

```json
{ "type": "advantage", "target": "save.all", "note": "contra magias" }
{ "type": "disadvantage", "target": "skill.stealth", "when": { "armorCategory": "heavy" } }
```

- `target`: `attack.<melee|ranged|spell>`, `attack.all`, `save.<ability>`, `save.all`, `check.<ability>`, `skill.<skill>`, `initiative`, `death_save` (Salvaguarda contra a Morte; ex.: Survivor do Champion).
- **Circunstâncias da rolagem:** prefira um predicado no `when` (ex.: `{ "against": { "condition": "frightened" } }`). O motor aplica automaticamente quando a rolagem tem esse contexto (Fase 4) e, na ficha estática, mostra o efeito como lembrete.
- `note` fica para circunstâncias que nenhum predicado expressa. Nesse caso a UI mostra o lembrete e o mestre decide.
- **Regra 2024:** havendo ao menos uma fonte de vantagem e uma de desvantagem, elas se anulam e a rolagem é normal, **qualquer que seja a quantidade** de cada uma.

### 3.4 `resistance` / `vulnerability` / `immunity`

```json
{ "type": "resistance", "damageType": "poison" }
{ "type": "vulnerability", "damageType": "fire" }
{ "type": "immunity", "damageType": "poison" }
{ "type": "immunity", "condition": "poisoned" }
```

- `damageType` (SRD): `acid`, `bludgeoning`, `cold`, `fire`, `force`, `lightning`, `necrotic`, `piercing`, `poison`, `psychic`, `radiant`, `slashing`, `thunder`.
- `immunity` aceita `damageType` **ou** `condition` (exatamente um).
- Várias resistências ao mesmo tipo contam como uma. Ordem de aplicação no dano (SRD 5.2.1): ajustes, depois resistência, depois vulnerabilidade. Imunidade zera.

### 3.5 `grant_proficiency`

```json
{ "type": "grant_proficiency", "category": "skill", "id": "perception" }
{ "type": "grant_proficiency", "category": "save", "id": "con" }
{ "type": "grant_proficiency", "category": "weapon", "id": "martial" }
{ "type": "grant_proficiency", "category": "skill", "id": "stealth", "level": "expertise" }
```

- `category`: `skill`, `save`, `armor` (`light`, `medium`, `heavy`, `shield`), `weapon` (`simple`, `martial` ou id de arma), `tool` (id de um item `tool` do compêndio; cada variante de jogo ou instrumento tem o seu), `language` (id do idioma).
- `properties` (só com `weapon` e id `simple`/`martial`): restringe às armas da categoria com **alguma** das propriedades. Ex.: `{ "type": "grant_proficiency", "category": "weapon", "id": "martial", "properties": ["finesse", "light"] }` ("armas marciais com Finesse ou Leve", Ladino).
- `level`: `proficient` (padrão) ou `expertise` (só para `skill` e `tool`; dobra o bônus de proficiência).
- Proficiências repetidas não se acumulam; vale o maior `level`.
- **Itens podem conceder proficiência** enquanto estão ativos (vestidos, empunhados ou sintonizados), como diz o texto de cada item no SRD (Bracers of Archery: Longbow e Shortbow; Belt of Dwarvenkind: Dwarvish). As proficiências dos itens entram antes da checagem de treinamento com armadura e escudo.
- `{ "category": "armor", "id": "self" }`: treinado com o próprio item que carrega o efeito, e não com a categoria inteira. Ex.: Elven Chain, "You are considered trained with this armor even if you lack training with Medium or Heavy armor". Só faz sentido em armaduras e escudos, e não aparece na lista de proficiências da ficha.

### 3.6 `grant_spell`

```json
{ "type": "grant_spell", "spellId": "light", "ability": "int", "uses": "at_will" }
{ "type": "grant_spell", "spellId": "misty_step", "ability": "wis", "uses": { "per": "long_rest", "count": 1 } }
{ "type": "grant_spell", "spellId": "faerie_fire", "ability": { "choice": "spellcasting_ability" }, "uses": { "per": "long_rest", "count": 1, "slots": true } }
```

- Concede magia fora da lista de magias da classe (espécie, talento, item).
- `ability`: atributo de conjuração usado nas CDs e ataques dessa magia. Pode ser fixo (`"int"`) ou `{ "choice": "<id>" }`: o atributo que o jogador escolheu numa escolha `ability` **da mesma fonte** (ex.: "INT, SAB ou CAR, escolha ao selecionar a linhagem").
- `uses`: `at_will`, `{ "per": "short_rest" | "long_rest", "count": n }` ou `"slot"` (usa espaços de magia normalmente). `count` aceita inteiro, `{ "proficiency": 1 }` ("um número de vezes igual ao seu bônus de proficiência") ou `{ "byLevel": [20 inteiros] }` (tabela pelo nível na escala da fonte, ex.: Favored Enemy do Patrulheiro, 2→6). A ficha mostra o número já resolvido. Com `"slots": true` no objeto, a magia também pode ser conjurada com espaços de magia além dos usos gratuitos (padrão de 2024: "uma vez sem espaço por descanso longo; também com espaços").
- Magia preparada ou conhecida por classe **não** é efeito: vem da lista de escolhas.

### 3.7 `grant_sense`

```json
{ "type": "grant_sense", "sense": "darkvision", "range": 60 }
```

```json
{ "type": "grant_sense", "sense": "darkvision", "range": 60, "extend": true }
```

```json
{ "type": "grant_sense", "sense": "darkvision", "range": 120, "magicalDarkness": true }
```

- `sense`: `darkvision`, `blindsight`, `tremorsense`, `truesight`. `range` em pés.
- Vale o maior `range` de cada sentido (não se acumulam).
- `extend: true` ("se você já tem Darkvision, o alcance aumenta em 60 ft", Goggles of Night): soma `range` ao alcance que as outras fontes dão; sem outra fonte, concede `range`. Vários `extend` se somam.
- `magicalDarkness: true` (só quando `sense === "darkvision"`): permite enxergar normalmente na escuridão mágica até o alcance concedido (ex.: *Devil's Sight* do Bruxo). Não se soma a Darkvision comum: o perfil de visão mantém `magicalDarknessVisionFeet` separado de `darkvisionFeet`.

### 3.8 `set_minimum_score`

```json
{ "type": "set_minimum_score", "ability": "str", "value": 19 }
```

O valor do atributo passa a ser pelo menos `value` (ex.: Manoplas de Força do Ogro). Não altera o valor base nem os pré-requisitos de construção.

### 3.8.1 `ability_increase`

```json
{ "type": "ability_increase", "ability": "dex", "value": 2, "max": 20 }
```

- Aumenta o atributo em `value`, sem passar de `max` (Ioun Stone: "Your Dexterity increases by 2, to a maximum of 20"). Se o atributo já está em `max` ou acima, não tem efeito.
- O teto vem **do texto de cada fonte**. O SRD não tem teto único para itens: Ioun Stones e Belt of Dwarvenkind dizem 20; Manuals e Tomes, 30 (estes são permanentes e entram como ajuste do mestre).
- Vale enquanto a fonte está ativa, como os demais efeitos. Aumentos permanentes da construção (antecedente, talentos) continuam nas escolhas, cada um com o seu teto.
- Vários aumentos se somam, cada um respeitando o seu `max`, na ordem em que aparecem. Depois deles vem `set_minimum_score`.

### 3.9 `weapon_mastery`

```json
{ "type": "weapon_mastery", "weaponId": "longsword" }
```

- Permite usar a propriedade de Maestria da arma indicada. A maestria em si (`cleave`, `graze`, `nick`, `push`, `sap`, `slow`, `topple`, `vex`) é declarada no **item**, não no efeito.
- A escolha de quais armas recebem maestria vem da lista de escolhas do personagem (ex.: Guerreiro nível 1), que gera estes efeitos.
- O comportamento de cada maestria em combate é do motor (`engine/mastery.ts`, nota 0038): Cleave, Graze e Topple viram ações que o Host resolve depois do ataque (`mastery.use`, `docs/network-protocol.md`); Sap, Slow e Vex aplicam seus efeitos temporários no combate; Push e Nick (ataque extra da Light) também têm suporte no fluxo de ataque/combate ou nota de posição quando manual.

### 3.10 `condition`

```json
{ "type": "condition", "condition": "poisoned" }
{ "type": "condition", "condition": "exhaustion", "level": 2 }
```

- Aplica uma condição enquanto a fonte estiver ativa (ex.: item amaldiçoado, ajuste do mestre).
- `condition` (SRD 5.2.1): `blinded`, `charmed`, `deafened`, `exhaustion`, `frightened`, `grappled`, `incapacitated`, `invisible`, `paralyzed`, `petrified`, `poisoned`, `prone`, `restrained`, `stunned`, `unconscious`.
- `level` só para `exhaustion` (1–6). Níveis de várias fontes se somam, com teto em 6. Cada nível: `-2` em todos os testes d20 e `-5 ft` em todo deslocamento. No nível 6 a criatura morre.
- Os efeitos mecânicos de cada condição são definidos pelo próprio motor a partir da tabela do SRD (Rules Glossary), não por dados externos (`engine/conditions.ts`, nota 0041):
  - **Implícitas:** Paralisado, Petrificado e Atordoado incluem Incapacitado; Inconsciente inclui Incapacitado e Caído.
  - **Rolagens da própria criatura:**
    - Desvantagem nos ataques: Cego, Envenenado, Caído e Impedido. Vantagem: Invisível.
    - Desvantagem nos testes de atributo (perícias, iniciativa): Envenenado.
    - Iniciativa: Desvantagem para Incapacitado, Vantagem para Invisível.
    - Salvaguardas: falha automática de FOR e DES para Paralisado, Petrificado, Atordoado e Inconsciente (vence o sucesso automático); Desvantagem de DES para Impedido.
  - **Ataques contra a criatura:**
    - Vantagem contra Cego, Paralisado, Petrificado, Impedido, Atordoado e Inconsciente. Desvantagem contra Invisível.
    - Caído: Vantagem a até 5 ft, Desvantagem mais longe.
    - Acerto a até 5 ft contra Paralisado ou Inconsciente é Acerto Crítico.
    - A distância sai das posições dos tokens; sem ela, Caído e o crítico automático viram lembrete.
  - **Outros efeitos:**
    - Deslocamento 0 para Agarrado, Paralisado, Petrificado, Impedido e Inconsciente.
    - Petrificado: Resistência a todo dano e Imunidade a Envenenado.
  - **Lembretes (o motor não sabe o contexto):**
    - Amedrontado: Desvantagem enquanto a fonte do medo estiver à vista.
    - Agarrado: Desvantagem contra quem não é o agarrador.
    - Enfeitiçado, Surdo, e a falha em testes que dependem da visão ou da audição: o mestre decide.

### 3.11 `half_proficiency`

```json
{ "type": "half_proficiency", "scope": "unproficient_skills" }
```

- Soma metade do bônus de proficiência (arredondada para baixo) aos testes de perícia em que a criatura **não** tem proficiência (Jack of All Trades, Bardo). Entra também na passiva dessas perícias.
- `scope` (lista fechada): `unproficient_skills`.

### 3.12 `grant_speed`

```json
{ "type": "grant_speed", "speed": "climb", "value": "walk" }
{ "type": "grant_speed", "speed": "fly", "value": 60 }
```

- Concede um deslocamento especial: `fly`, `swim`, `climb` ou `burrow`. `value` é em pés, ou `"walk"` para "igual ao seu Deslocamento" (já com bônus e penalidades do deslocamento a pé).
- Vale o maior entre as concessões. Depois somam-se os `flat_bonus` em `speed.<tipo>`.

### 3.13 `attack_ability`

```json
{ "type": "attack_ability", "ability": "dex", "when": { "all": [{ "attackKind": "melee" }, { "any": [{ "weaponCategory": "simple" }, { "weaponProperty": "light" }] }, { "wearingArmor": false }, { "wieldingShield": false }] } }
```

- Permite usar outro atributo no ataque e no dano das armas que satisfazem o `when` (ex.: Martial Arts do Monge). `scope: "weapon"`: só na arma que carrega o efeito (Shillelagh). O motor usa o maior entre o atributo normal da arma e os permitidos.
- `replaces: true` (nota 0143): o atributo substitui o normal, mesmo menor (True Strike: "uses your spellcasting ability ... instead of using Strength or Dexterity").

### 3.14 `damage_reduction`

```json
{ "type": "damage_reduction", "damageType": "cold", "amount": "2d8" }
```

- Reduz o dano do tipo recebido em `amount` (dados ou inteiro), a cada vez que a criatura sofre esse dano (Ring of Warmth).
- Rolada pelo motor ao aplicar o dano (`applyDamage`), com o RNG do Host. Várias reduções se somam. O dano não fica negativo.
- Ordem no dano (SRD 5.2.1, "Damage Resistance and Vulnerability"): imunidade zera; senão, reduções (ajustes), depois Resistência (metade, para baixo), depois Vulnerabilidade (dobro).

### 3.15 `extra_damage`

```json
{ "type": "extra_damage", "dice": "1d8", "damageType": "radiant", "when": { "attackKind": "melee" } }
{ "type": "extra_damage", "dice": "2d6", "scope": "weapon" }
```

- Dano extra em dados quando o ataque com arma acerta (Radiant Strikes do Paladino: "+1d8 Radiant" em ataques corpo a corpo).
- `damageType` ausente: o mesmo tipo do dano da arma (Vicious Weapon: "of the same type as the weapon's normal damage").
- `scope: "weapon"` (só em itens): vale só nos ataques com a arma daquela entrada do inventário, como `attack.weapon`.
- O `when` é avaliado no contexto do ataque. A ficha lista o dano extra em cada ataque; a rolagem soma quando o ataque acerta, e o crítico dobra esses dados também (regra do SRD para dados de dano).
- Dano extra que depende do alvo ("contra Undead") ou de escolha por turno (Divine Strike, Sneak Attack) não usa este efeito: usa `attack_rider` (3.29).

### 3.16 `crit_range`

```json
{ "type": "crit_range", "min": 19 }
```

- Os ataques com arma da criatura fazem Acerto Crítico com `min` ou mais no d20 (Improved Critical: 19–20; Superior Critical: 18–20).
- Vale o menor `min` entre as fontes ativas (não se acumulam). O `when` é avaliado no contexto do ataque.

### 3.17 `d20_rule`

Regra que muda o resultado de um Teste d20 (ataque, salvaguarda ou teste de atributo), aplicada pelo motor na rolagem (`rollD20`).

```json
{ "type": "d20_rule", "rule": "reroll", "on": 1, "target": "d20_test" }
{ "type": "d20_rule", "rule": "minimum_die", "value": 10, "target": "check.proficient" }
{ "type": "d20_rule", "rule": "minimum_total", "value": { "score": "str" }, "target": "check.str" }
{ "type": "d20_rule", "rule": "auto_success", "target": "save.all", "when": { "against": { "source": "magic" } } }
{ "type": "d20_rule", "rule": "count_as_20", "min": 18, "target": "death_save" }
```

| `rule` | Campos | O que faz | Exemplo no SRD |
|---|---|---|---|
| `reroll` | `on` (1–20) | Cada d20 que mostrar `on` é rolado de novo uma vez, e vale o novo valor. | Halfling Luck: "When you roll a 1 on the d20 of a D20 Test, you can reroll the die, and you must use the new roll." |
| `minimum_die` | `value` (1–20) | O d20 mantido vale pelo menos `value`. | Reliable Talent: "treat a d20 roll of 9 or lower as a 10". |
| `minimum_total` | `value`: inteiro ou `{ "score": <ability> }` | O total vale pelo menos `value` (o valor do atributo, não o modificador). | Indomitable Might: "If your total for a Strength check or Strength saving throw is less than your Strength score, you can use that score in place of the total." |
| `auto_success` | — | A salvaguarda ou o teste é um sucesso, qualquer que seja o resultado. | Greater Magic Resistance: "automatically succeeds on saving throws against spells and other magical effects". |
| `count_as_20` | `min` (2–20) | Um d20 de `min` ou mais vale como 20 natural. | Survivor: "when you roll 18–20 on a Death Saving Throw, you gain the benefit of rolling a 20 on it". |

- `target`: os alvos de `advantage` (3.3) e mais:
  - `d20_test`: todo Teste d20 (ataques, salvaguardas, testes de atributo, iniciativa e Salvaguardas contra a Morte);
  - `check.all`: todo teste de atributo;
  - `check.proficient`: testes de atributo que usam uma proficiência em perícia ou ferramenta da criatura. Meia proficiência (Jack of All Trades) não conta.
- O texto do SRD diz "you can" nessas regras, mas nenhuma delas piora a rolagem. Por isso o motor as aplica sempre, e cada passo fica no registro da rolagem (o mestre pode desfazer).
- Várias regras do mesmo tipo não se acumulam: `reroll` rola cada dado só uma vez; de `minimum_die` e `minimum_total` vale o maior; de `count_as_20` vale o menor `min`.
- O `when` é avaliado no contexto da rolagem. Na ficha estática, uma regra com `when` desconhecido aparece como lembrete, como as vantagens.

### 3.18 `damage_die_minimum`

```json
{ "type": "damage_die_minimum", "min": 3, "when": { "all": [{ "attackKind": "melee" }, { "twoHanded": true }] } }
```

- Cada dado de dano do ataque que mostrar menos que `min` vale `min` (Great Weapon Fighting: "treat any 1 or 2 on a damage die as a 3"). Vale para todos os dados de dano do ataque, inclusive os de `extra_damage` e os dobrados no crítico.
- Vale o maior `min` entre as fontes. O `when` é avaliado no contexto do ataque; a ficha mostra o mínimo em cada ataque, separado para o uso com duas mãos de uma arma Versatile.

### 3.19 `minimum_speed`

```json
{ "type": "minimum_speed", "value": 30, "ignoreArmorPenalty": true }
```

- O Deslocamento a pé passa a ser pelo menos `value` ("your Speed becomes 30 feet unless your Speed is higher", Boots of Striding and Springing). O mínimo vale sobre o deslocamento com os bônus, antes das penalidades.
- `ignoreArmorPenalty: true`: a armadura com exigência de FOR não atendida não reduz o deslocamento ("your Speed isn't reduced by [...] wearing Heavy Armor"). A Exaustão continua reduzindo.
- Vale o maior `value` entre as fontes. Carga (encumbrance) não é calculada pela ficha.

### 3.20 `base_override`

```json
{ "type": "base_override", "removeStrength": true, "removeStealthDisadvantage": true }
{ "type": "base_override", "addProperties": ["finesse"], "damageType": "radiant", "proficiencyWith": ["longsword", "shortsword"] }
```

- Em itens mágicos com item base, ou num ajuste com `weapon`: altera o item base **daquela entrada do inventário** enquanto a parte mágica está ativa. Os outros itens não mudam.
- Armadura: `removeStrength` (a exigência de FOR some) e `removeStealthDisadvantage` (a Desvantagem em Stealth do item base some). Ex.: Mithral Armor.
- Arma: `addProperties` (propriedades a mais), `damageType` (troca o tipo do dano da arma), `damageDice` (troca o dado, também com as duas mãos: Shillelagh) e `proficiencyWith` (proficiente se tiver proficiência com alguma destas armas, além da própria arma base). Ex.: Sun Blade, "functions as a Longsword with the Finesse property. If you are proficient with Longswords or Shortswords, you are proficient with the Sun Blade [...] deals Radiant damage instead of Slashing damage".
- Pelo menos um campo. O id da arma (predicado `weaponId`) continua sendo o do item base.

### 3.21 `reminder`

```json
{ "type": "reminder", "on": "initiative", "note": "Recupera até 2 usos de Inspiração de Bardo." }
{ "type": "reminder", "on": "turn_end", "note": "Pode encerrar Enfeitiçado, Amedrontado ou Envenenado em você.", "when": { "any": [{ "hasCondition": "charmed" }, { "hasCondition": "frightened" }, { "hasCondition": "poisoned" }] } }
```

- Lembrete que o Host publica no chat num momento do combate (nota 0043). O motor não aplica nada: é para o que depende de um recurso ou de uma escolha que a mesa não controla (usos de Fúria, Pontos de Foco, Inspiração Heroica, trocar de iniciativa).
- `on`: `initiative` (logo depois de a criatura rolar a iniciativa, em `combat.start` ou `combat.add`), `turn_start` (no início do turno dela) ou `turn_end` (no fim do turno dela).
- `note` é **obrigatório** aqui: é o texto do lembrete (pt-BR).
- O `when` é avaliado com o estado da criatura naquele momento (condições, armadura); predicados de rolagem ficam desconhecidos, e o lembrete não aparece.
- A ficha lista os lembretes ativos em `triggers`.

### 3.22 `turn_start_heal`

```json
{ "type": "turn_start_heal", "value": 5, "ability": "con", "bloodiedOnly": true }
```

- No início de cada turno da criatura em combate, o Host aplica a cura de `value` + o modificador de `ability` (se houver), no mínimo 0, e registra no chat (Heroic Rally: "regain Hit Points equal to 5 plus your Constitution modifier").
- `bloodiedOnly: true`: só se a criatura estiver Sangrando (*Bloodied*: metade dos PV máximos ou menos) **e** com pelo menos 1 PV. Com 0 PV, nunca cura (a criatura está morrendo).
- `atZero: true` (Aura of Life; nota 0139): só com 0 PV. O personagem que começa o turno morrendo recupera a cura no lugar da Salvaguarda contra a Morte.
- A cura segue as regras de PV (`engine/hit-points.ts`): não passa do máximo e não mexe nos PV temporários. O mestre corrige pelos PV, se precisar.
- O `when` é avaliado como no `reminder`.
- Num traço de monstro (Regeneration; nota 0094), o Host cura o token no início do turno dele. Sem PV, nada; com 0 PV, só com `fromZero: true` (o Troll "morre só se começar o turno com 0 PV e não regenerar"). `suppressedBy`: se o monstro sofrer dano de um desses tipos, não cura no próximo turno dele (o Host marca o token até o fim desse turno, com um lembrete no início dele).

```json
{ "type": "turn_start_heal", "value": 15, "bloodiedOnly": false, "fromZero": true, "suppressedBy": ["acid", "fire"] }
```

### 3.23 `keep_concentration`

```json
{ "type": "keep_concentration", "spellId": "hunters_mark" }
```

- Sofrer dano não quebra a Concentração nesta magia: o Host não pede a salvaguarda de Constituição (Relentless Hunter: "Taking damage can't break your Concentration on Hunter's Mark"). Ficar Incapacitado ou morrer continua encerrando.
- `spellId`: id da magia do compêndio. A ficha lista as magias em `spellcasting.keepConcentration`.

### 3.24 `resource`

```json
{ "type": "resource", "id": "rage", "name": "Rage", "max": { "byLevel": [2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6] }, "recharge": "short_rest_one" }
{ "type": "resource", "id": "bardic_inspiration", "name": "Bardic Inspiration", "max": { "ability": "cha", "min": 1 }, "recharge": "long_rest" }
{ "type": "resource", "id": "lay_on_hands", "name": "Lay On Hands", "max": { "perLevel": 5 }, "recharge": "long_rest" }
```

- Um recurso de uso limitado que o personagem gasta e os descansos devolvem (nota 0052): usos de Rage, Bardic Inspiration, Channel Divinity, Focus Points, a reserva de PV do Lay On Hands.
- `id`: o mesmo id para o mesmo recurso em fontes diferentes (Channel Divinity do Clérigo e do Paladino; Font of Inspiration muda a recarga da Bardic Inspiration).
- `name`: o nome mostrado na ficha e no chat.
- `max`: um valor (`BonusValue` da seção 3.1: inteiro, atributo com `min`, múltiplo da proficiência, por nível) ou `{ "byLevel": [20 valores] }`, pelo nível na escala da fonte (o da classe para características de classe, o do personagem para espécie e talento). Máximo 0: o recurso não aparece.
- `recharge`: `long_rest` (o descanso longo devolve todos), `short_rest` (o curto ou o longo devolvem todos), `short_rest_one` (o curto devolve 1, o longo todos) ou `turn_start` (todos no início do turno de quem tem, no combate, e em qualquer descanso: Peerless Aim, "until the start of your next turn"; nota 0105).
- **Mesmo `id` de várias fontes:** vale o maior `max` e a recarga mais generosa (`turn_start` > `short_rest` > `short_rest_one` > `long_rest`); o nome é o da primeira fonte.
- A ficha lista os recursos em `resources`, já resolvidos. O motor conta os usos; o que o recurso faz está em `feature_use` (3.30), quando é automatizado.
- **Magias concedidas com usos por descanso** (`grant_spell` com `uses: { per, count }`, seção 3.6) viram recursos automáticos, com id `spell_<id da magia>`, o nome da magia e a recarga do `per` (`long_rest`, ou `short_rest` para `short_rest`). Conjurar sem espaço gasta deles (nota 0053).

### 3.25 `d20_bonus`

Dado somado (ou subtraído) a um Teste d20, rolado a cada rolagem (nota 0060).

```json
{ "type": "d20_bonus", "dice": "1d4", "target": "save.all" }
{ "type": "d20_bonus", "dice": "1d4", "target": "skill.stealth" }
{ "type": "d20_bonus", "dice": "1d4", "target": "attack.all", "subtract": true }
```

- `dice`: expressão de dados. `subtract: true` subtrai o resultado (Bane: "must subtract 1d4").
- `target`: os alvos do `d20_rule` (3.17): os de `advantage`, mais `d20_test`, `check.all` e `check.proficient`.
- Exemplos no SRD: Bless ("adds 1d4 to the attack roll or save"), Guidance ("adds 1d4 to any ability check using the chosen skill").
- Rolado pelo Host em `rollD20`, depois do modificador e antes de `minimum_total` e da CD. Cada dado fica no registro da rolagem ("Bless (Elara): +3 (1d4)").
- Vários `d20_bonus` se somam. A mesma magia não se acumula porque o efeito de magia é substituído (nota 0060), não por regra deste efeito.
- O `when` segue a regra das vantagens: desconhecido na ficha estática vira lembrete e vale quando a rolagem confirma o contexto.

### 3.26 `attacks_against`

Vantagem ou Desvantagem de quem ataca a criatura (nota 0062), ou nenhuma Vantagem (nota 0086).

```json
{ "type": "attacks_against", "mode": "advantage", "note": "se o atacante puder ver o alvo" }
{ "type": "attacks_against", "mode": "disadvantage", "from": ["fiend", "undead"] }
{ "type": "attacks_against", "mode": "no_advantage", "when": { "not": { "hasCondition": "incapacitated" } } }
```

- `suppressible: true` (Cloak of Displacement; nota 0147): o efeito para depois de a criatura sofrer dano (`damage.apply`), até o início do próximo turno dela no combate (efeito temporário `suppressed`), e enquanto ela está Agarrada, Impedida, Paralisada, Petrificada, Atordoada ou Inconsciente (Deslocamento 0).
- `mode`: `advantage` (Faerie Fire), `disadvantage` (Blur), `no_advantage` (Elusive): o ataque perde toda Vantagem, inclusive a declarada e a da ficha de quem ataca; as anuladas vão para o lembrete. A Desvantagem continua. Ou `miss` (Greater Magic Resistance; nota 0093): o ataque erra sozinho, mesmo com 20 natural, com a nota "Erra sozinho" no chat.
- Num traço de monstro, `when` vale com o estado do monstro alvo (condições, Sangrando) e o ataque que chega (`attackKind`, `attackRange`): `{ "attackKind": "spell" }` só nos ataques de magia.
- `from`: só vale para atacantes destes tipos de criatura. O tipo vem do bloco do monstro; um personagem é Humanoide. Sem o tipo (atacante fora do mapa ou sem bloco), vira lembrete.
- `note`: ressalva do texto, publicada como lembrete no ataque. O efeito vale; quem ataca desfaz com a Vantagem ou a Desvantagem declarada.
- Vale nos ataques com arma, de monstro e de magia contra o token.

### 3.27 `minimum_ac`

CA mínima (Barkskin, nota 0062). Aplicada depois das fórmulas e dos bônus de CA, escudo incluído.

```json
{ "type": "minimum_ac", "value": 17 }
```

### 3.28 `target_damage`

Dano extra de quem conjurou quando acerta com uma jogada de ataque, com arma ou magia (nota 0063).

```json
{ "type": "target_damage", "dice": "1d6", "damageType": "necrotic" }
{ "type": "target_damage", "dice": "2d8", "damageType": "cold", "within": 15 }
```

- Sem `within`, o efeito fica no alvo marcado e vale só para quem conjurou (Hex, Hunter's Mark).
- Com `within`, fica em quem conjurou e vale contra alvos até essa distância em pés (Conjure Minor Elementals). Sem a distância, vira lembrete.
- Os dados dobram no Acerto Crítico. Só vale como efeito de magia (`spell`).

### 3.29 `attack_rider`

Dano extra do ataque com arma que depende do alvo, do d20 ou da escolha de quem ataca (nota 0077).

```json
{ "type": "attack_rider", "id": "colossus_slayer", "name": "Colossus Slayer", "dice": "1d8", "mode": "auto", "oncePerTurn": true, "injured": true }
{ "type": "attack_rider", "id": "dragon_slayer", "name": "Dragon Slayer", "dice": "3d6", "mode": "auto", "scope": "weapon", "onlyTypes": ["dragon"] }
{ "type": "attack_rider", "id": "fires_burn", "name": "Fire's Burn", "dice": "1d10", "damageType": "fire", "mode": "choice", "cost": { "resource": "giant_ancestry" } }
```

- `mode`: `auto` entra sozinho no acerto; `choice`, quando quem ataca marca.
- `dice`: dados, ou `byLevel` (20 valores) pelo nível na escala da fonte. Um efeito de mesmo `id` que vem depois substitui o anterior (Improved Divine Strike).
- `damageType`: um tipo, uma lista à escolha, ou ausente (o da arma).
- Condições: `ability` (o atributo do ataque), `onlyTypes` e `exceptTypes` (o tipo do alvo), `injured` (o alvo já perdeu PV), `natural20`, e o `when` do ataque. Sem saber o alvo, um `auto` vira lembrete.
- `sneak`: a regra do Sneak Attack; fora dela, o ataque leva um aviso e não é bloqueado.
- `forgoAdvantage` (nota 0105): marcado, o ataque perde toda Vantagem, e o Host recusa se ele tem Desvantagem (Brutal Strike). `requiresUse`: só enquanto o estado (`buff`) dessa característica dura no personagem (Reckless Attack).
- `oncePerTurn`: o Host controla com o personagem no combate; fora dele, vale sempre.
- `cost`: gasto só no acerto: `resource` (um uso), `pactSlot` (um espaço de Pacto, com `perSlotLevel` por círculo) ou `charges` da arma.
- `scope: "weapon"`: como no `extra_damage`. Os dados dobram no Acerto Crítico; um número fixo, não. `note` vira lembrete no ataque.
- `pactWeapon`: só nos ataques com a arma do pacto (Lifedrinker; nota 0104).
- Nota 0117: `marked` só entra contra o alvo que quem ataca marcou com essa marca (a parte `mark` de um uso; Oathbow). `onHitSave` (`ability`, `dc`, `conditions`, `failNote`): no acerto em que o dano extra entra, o alvo rola a salvaguarda, como uma parte `save` de característica (Staff of Withering, Sword of Wounding).
- Nota 0147: `afterDamage` (`maxHp`, `ability`, `dc`, `onSuccess`): depois do dano do ataque com a arma aplicado (`damage.apply`), o monstro alvo dos `onlyTypes` com `maxHp` PV ou menos rola a salvaguarda; na falha, é destruído; no sucesso, as condições de `onSuccess` até o fim do próximo turno de quem atacou (Mace of Disruption).
- Nota 0127 (venenos): `onHitSave.damage` (`dice` e `type`) é o dano da salvaguarda, com `onSuccess` (`half` ou `none`, padrão `none`). `consumed: true`: o efeito é entregue uma vez; o Host tira da arma o ajuste que o dá no acerto em que ele entra. Com `dice: "0"`, não há dano extra, só a salvaguarda (Wyvern Poison).

### 3.30 `feature_use`

Característica que o jogador usa na mesa (nota 0078). A ficha a lista em `featureUses`, já com os números.

```json
{ "type": "feature_use", "id": "second_wind", "name": "Second Wind", "action": "Ação Bônus", "cost": { "resource": "second_wind" }, "parts": [{ "kind": "heal", "dice": "1d10", "bonus": [{ "perLevel": 1 }] }] }
```

- `cost`: usos do recurso (`amount`, padrão 1). `targets`: `self`, `one` ou `many` (vários alvos escolhidos no mapa, até `maxTargets`, um `BonusValue`, no mínimo 1; nota 0082). `forbidHeavyArmor`: não com armadura pesada. `action`, `duration` e `note` são texto para a mesa. Nota 0109: o `feature_use_cost` (3.60) dá o custo quando os usos acabam; `during: "short_rest"` só deixa usar durante um descanso curto de quem usa (Sorcerous Restoration).
- Partes, na ordem: `heal` (dados, `bonus` somados, `minimum`, `temporary`), `pool_heal` e `pool_restore` (a reserva gasta o que quem usa escolher), `restore` (condições que terminam), `condition` (com `until`), `regain` (todos os usos de outro recurso) e `buff` (estado em quem usou), `inspire` (o dado de inspiração que o alvo guarda; nota 0079), `save` e `fail_damage` (nota 0082), `note` (um texto para a mesa no registro do uso; nota 0083) e `mark` (nota 0085). A `condition` aceita `maxSize` (só em alvos desse tamanho ou menores). A `regain` aceita `amount` (nota 0109): recupera até esse valor (um `BonusValue` ou `byLevel`, 20 valores pelo nível na escala da fonte), em vez de todos.
- `save`: salvaguarda de `ability` dos alvos. `dc`: `"spell"` (a CD de magia da classe da fonte) ou `{ "ability": "con" }` (8 + proficiência + o modificador). `damage` (`dice` ou `byLevel`, `bonus` somados, `type`: um tipo ou a lista à escolha de quem usa) é rolado uma vez para todos; `onSuccess`: `half` ou `none`. `conditions` entram na falha; com `endsOnDamage`, acabam quando o alvo sofre dano, menos o desta mesma característica. `onlyTypes`: só criaturas desses tipos rolam (as outras ficam de fora, com nota). Ex.: `{ "kind": "save", "ability": "wis", "dc": "spell", "conditions": ["frightened", "incapacitated"], "endsOnDamage": true, "onlyTypes": ["undead"] }` (Turn Undead).
- Na `save` (nota 0083): `until` (`user_turn_start` ou `user_turn_end`) dá a duração por turno das condições; `failNote` é o que a falha faz além delas, para a mesa (empurrado); `successEffect: "stunning"` põe no sucesso a Vantagem no próximo ataque contra o alvo, até o início do próximo turno de quem usou (efeito do combate); `damage.exceptTypes` são os tipos de criatura que não sofrem o dano (Infernais no Hurl Through Hell).
- Na `save` (nota 0085): `until: "target_turn_end"` dura até o fim do próximo turno do alvo (com um alvo só, no combate); `maxSize` deixa de fora os alvos maiores que esse tamanho, com nota (Trip: `large`).
- `mark` (nota 0085): `{ "kind": "mark", "id": "quivering_palm" }` guarda o alvo no personagem, um por `id` (marcar outro substitui). Com `many: true` (nota 0112), marca todos os alvos do uso de uma vez e troca os marcados antes (Gift of the Protectors). Uma característica com `marked: "<id>"` age no marcado, sem escolher alvo, e a marca sai com o uso (encerrar o Quivering Palm). A duração em dias fica com a mesa.
- `onHit` (nota 0083): a característica é usada a partir de um ataque do personagem que acertou, e o alvo é o do ataque. `attacks`: `any`, `unarmed` (Ataque Desarmado) ou `monk` (ele ou uma arma de Monge: corpo a corpo simples, ou marcial com Light). `oncePerTurn` (no combate). `rider`: só se esse dano extra entrou no ataque (Eldritch Smite). `afterUse`: só depois dessa característica no mesmo turno, no combate (Flurry of Blows). `group`: uma só do grupo por ataque (as técnicas da Open Hand). Nota 0106: `miss` vale também num ataque que errou (Horde Breaker); `markedBy` só se o alvo do ataque tem a marca dessa magia de quem usa (Superior Hunter's Prey); `secondTarget` age em outra criatura, escolhida no uso, a até `within` ft do alvo do ataque.
- `fail_damage`: dano nos que falharam na `save` anterior, rolado uma vez: `count` dados (`BonusValue`, como `{ "ability": "wis", "min": 1 }`) de `sides` faces, do `type` (Sear Undead).
- `inspire`: `dice` é uma expressão ou `byLevel` (20 valores) pelo nível na escala da fonte. O alvo é outro personagem, que guarda um dado de cada vez e o soma depois de ver uma rolagem dele (Teste d20) que falhou. O dado acaba ao ser usado, descartado ou no fim de um descanso (a mesa não tem relógio para a hora do texto).
- `buff`: os efeitos do catálogo ficam na ficha como ajuste ligado à característica, com os números do momento, até o dono encerrar, o `until` ou um `endsOn` (`incapacitated`, `unconscious`, `heavy_armor`; a morte, sempre). `noSpells`: não conjura nem se concentra. `weapon`: os efeitos são de uma arma corpo a corpo.
- Um de mesmo `id` que vem depois substitui o anterior (Persistent Rage).
- `heal` com `chosen: true` (nota 0114): a cura vai na criatura escolhida à parte (`targetTokenId`), não nos alvos do uso (Land's Aid).
- `area` e `areaAllies` (nota 0114): a área que o uso põe no mapa, como gabarito que dura até alguém tirar (posicionar de novo move). Quem é do lado de quem usa e está dentro ganha as Resistências da ficha de quem usou que vêm da fonte `areaAllies.resistancesFrom` e o lembrete `areaAllies.reminder` nos ataques contra ele (Nature's Sanctuary: a Resistência do Nature's Ward e a meia cobertura).
- `split_heal` (nota 0112): `{ "kind": "split_heal", "total": { "perLevel": 5 }, "bloodied": true, "upToHalf": true }` cura os alvos na quantidade que quem usa escolhe para cada um, somando até `total`; `bloodied`: só em quem está Sangrando; `upToHalf`: ninguém passa da metade dos PV máximos (Preserve Life).
- **Recursos convertidos** (nota 0111): `slotCost` (`minLevel` e `maxLevel`, padrão 1 e 9) faz o uso custar um espaço de magia que quem usa escolhe (Font of Inspiration); `whenEmpty` só deixa usar sem usos desse recurso, e `oncePerTurn`, uma vez em cada turno de quem usa, no combate (Wild Resurgence). Partes: `spend` (gasta `amount` usos de outro `resource`), `create_slot` (cria um espaço de `level`, ou com `perUse`, `levels` círculos por uso gasto do `resource`, quantos quem usa escolher: Nature Magician; o espaço criado some no descanso longo) e `recover_slots` (`pact`: os da Magia de Pacto, `half` arredondada para cima ou `all`; ou `levels`, um `BonusValue` ou `byLevel`, e `maxSlotLevel`: os espaços gastos que quem usa escolhe, somando até esse número de círculos: Arcane Recovery). `create_slot` e `recover_slots` exigem exatamente uma das duas formas.
- `extra_action` (nota 0104): mais uma ação no turno de quem usa. No combate, na vez do personagem, a ação Attack conta de novo nos ataques do turno (Action Surge); fora dela, fica com a mesa.
- `hit_die` (nota 0106): quem usa gasta o maior Dado de Vida disponível e recupera o rolado mais o modificador de CON, no mínimo 1 (Lifedrinker). Sem Dado de Vida, recusado.
- `weapon_attack` (nota 0106): outro ataque com a arma do ataque de origem, contra o alvo do uso, que não conta na ação Attack (Horde Breaker).
- `mark_damage` (nota 0106): o dano extra da marca da magia `spellId` de quem usa, a do alvo do ataque de origem, rolado no alvo do uso como proposta (Superior Hunter's Prey).
- `combat_effect` (nota 0105): um efeito temporário do combate. `steady` fica em quem usa até o fim do turno e dá Vantagem no próximo ataque dele (Steady Aim). No alvo, até o início do próximo turno de quem usou: `hamstring` (deslocamento −15 ft, um rótulo no token), `staggering` (Desvantagem na próxima salvaguarda dele, que gasta o efeito) e `sundering` (+5 no próximo ataque de outra criatura contra ele, que gasta o efeito). Fora do combate, vira nota. De novo no mesmo alvo, substitui o anterior.

### 3.31 `feature_use_part`

Acrescenta uma parte a uma característica de outra fonte: `{ "type": "feature_use_part", "use": "lay_on_hands", "part": { … } }` (Restoring Touch, Mindless Rage). Uma parte `buff` numa característica que já tem um estado soma os efeitos a ele, num ajuste só (as imunidades do Mindless Rage na Rage; nota 0112).

### 3.32 `vision_range`

Configura o alcance de visão normal em áreas iluminadas para a ficha (`VisionProfile.normalRangeFeet`, nota 0081).

```json
{ "type": "vision_range", "range": 120 }
{ "type": "vision_range", "range": "unlimited" }
{ "type": "vision_range", "range": 30, "mode": "cap" }
```

- `range`: inteiro não negativo múltiplo de `5` (em pés) ou `"unlimited"`. Sem nenhum efeito `vision_range`, a visão normal em áreas iluminadas é `"unlimited"` (`null` no perfil derivado).
- `mode`: `"set"` (padrão) ou `"cap"`.
  - Entre vários `"set"`, vale o maior alcance (`"unlimited"` supera qualquer valor finito).
  - Entre vários `"cap"`, vale o menor limite finito, que limita o alcance base resolvido (útil para maldições, clima ou restrições da mesa).

### 3.33 `self_inspiration`

Uso próprio depois de ver uma rolagem sua que falhou, gastando um uso do recurso: soma um dado (Peerless Skill, nota 0079; Dark One's Own Luck), rola o d20 de novo com um bônus (Indomitable) ou o transforma em 20 (Stroke of Luck; nota 0087).

```json
{ "type": "self_inspiration", "id": "peerless_skill", "name": "Peerless Skill", "resource": "bardic_inspiration", "dice": { "byLevel": ["1d6", "…"] }, "rolls": ["check", "attack"], "keepOnFailure": true }
{ "type": "self_inspiration", "id": "indomitable", "name": "Indomitable", "resource": "indomitable", "use": "reroll", "bonus": [{ "perLevel": 1 }], "rolls": ["save"] }
{ "type": "self_inspiration", "id": "stroke_of_luck", "name": "Stroke of Luck", "resource": "stroke_of_luck", "use": "twenty", "rolls": ["check", "attack", "save"] }
{ "type": "self_inspiration", "id": "peerless_aim", "name": "Peerless Aim", "resource": "peerless_aim", "use": "hit", "rolls": ["attack"] }
{ "type": "self_inspiration", "id": "ring_of_evasion", "name": "Ring of Evasion", "charges": 1, "use": "succeed", "rolls": ["save"], "ability": "dex" }
```

- Nota 0116: no lugar do `resource`, `charges` gasta as cargas do item que concede o efeito (um item ativo com cargas bastantes; Ring of Evasion); exatamente um dos dois. `use: "succeed"` faz a salvaguarda que falhou passar, sem mudar o d20 (só com `rolls: ["save"]`). `ability`: só nas salvaguardas desse atributo (a salvaguarda forçada e a de Concentração esperam por ele; a contra a Morte, não).

- `use`: `die` (o padrão; exige `dice`), `reroll` (rola o d20 de novo, no mesmo modo, mantém os outros modificadores e soma `bonus`; a nova rolagem vale, e o 20 e o 1 dela são naturais) ou `twenty` (o d20 passa a valer 20, sem os efeitos do 20 natural: o ataque não vira crítico, a Salvaguarda contra a Morte não recupera 1 PV; escolha do usuário, nota 0087). `bonus`: `BonusValue` somados, no `reroll`.
- Um recurso por rolagem: o dado guardado ou um uso próprio. O 1 natural do ataque e da Salvaguarda contra a Morte só se salva com `reroll` ou `twenty`; a falha automática, com nada.

- `rolls`: as rolagens em que vale: `check` (perícias e iniciativa), `attack` e `save` (salvaguardas, inclusive contra a Morte).
- `dice`: como no `inspire` (3.30). `keepOnFailure`: se a rolagem continuar falhando, o uso não é gasto (o Host só sabe com a CD ou a CA; na rolagem solta, gasta e avisa).
- Usado como o dado guardado: depois de ver a rolagem, por quem a fez. Um de mesmo `id` que vem depois substitui.

### 3.34 `unarmed_damage`

O dado de dano do Ataque Desarmado no lugar do 1 (Martial Arts, nota 0083). Vários: vale o maior.

```json
{ "type": "unarmed_damage", "dice": { "byLevel": ["1d6", "…", "1d12"] }, "when": { "wearingArmor": false } }
```

- Toda ficha tem o **Ataque Desarmado** entre os ataques (`instanceId: "unarmed"`, `itemId: "unarmed_strike"`): corpo a corpo, sempre proficiente, dano de 1 + FOR, contundente, sem maestria. É arma simples para os predicados (o `attack_ability` do Martial Arts deixa usar DES).

### 3.35 `rider_option` e `rider_option_limit`

Opções de um dano extra `choice` (3.29), escolhidas antes de rolar e pagas com dados dele (Cunning Strike no Sneak Attack; nota 0085).

```json
{ "type": "rider_option", "rider": "sneak_attack", "id": "trip", "name": "Trip", "dice": 1, "parts": [{ "kind": "save", "ability": "dex", "dc": { "ability": "dex" }, "conditions": ["prone"], "maxSize": "large" }] }
{ "type": "rider_option", "rider": "sneak_attack", "id": "poison", "name": "Poison", "dice": 1, "requires": { "item": "poisoners_kit" }, "parts": [{ "kind": "save", "ability": "con", "dc": { "ability": "dex" }, "conditions": ["poisoned"] }] }
{ "type": "rider_option_limit", "rider": "sneak_attack", "max": 2 }
```

- `rider`: o `id` do dano extra. `dice`: quantos dados dele a opção custa; a soma das escolhidas cabe nos dados que ele tem, e pode levar todos (sem dano extra). `0`: a opção não custa dados (os efeitos do Brutal Strike; nota 0105).
- `parts`: as partes do `feature_use` (3.30), com os números da fonte, contra o alvo do ataque, depois do dano. O dano do próprio ataque não encerra o que elas impõem com `endsOnDamage` (Knock Out).
- `requires`: um item que precisa estar no inventário (o Poisoner's Kit); sem ele, a opção não pode ser escolhida.
- `rider_option_limit`: quantas opções por ataque; sem ele, uma. Vários: vale o maior (Improved Cunning Strike). Uma opção de mesmo `id` que vem depois substitui.
- A ficha lista as opções no dano extra (`options`: `max` e a lista, com `available`).

### 3.36 `evasion`

Numa salvaguarda do atributo que dá metade do dano no sucesso, o sucesso não sofre dano e a falha sofre metade (Evasion; nota 0086).

```json
{ "type": "evasion", "ability": "dex", "when": { "not": { "hasCondition": "incapacitated" } } }
```

- Só muda as salvaguardas com `onSuccess: "half"`; as de "nada no sucesso" ficam como estão. O corte vem antes das defesas do alvo.
- A ficha lista os atributos em `evasion`. Num traço de monstro (o Assassin), o Host confere o Incapacitado ao rolar.

### 3.37 `damage_twice`

No acerto com uma arma, os dados de dano dela são rolados duas vezes e fica o maior total (Savage Attacker; nota 0086).

```json
{ "type": "damage_twice", "oncePerTurn": true }
```

- Só os dados da arma (no crítico, os dobrados); o bônus e os danos extras não. Não vale no Ataque Desarmado, que não é arma.
- `oncePerTurn`: no combate, uma vez por turno pelos usos do turno, como o dano extra (3.29); fora dele, sempre. Os dois totais vão nas notas do ataque.

### 3.38 `damage_reaction`

Reação ao sofrer dano, usada na proposta de dano antes de o mestre aplicar (nota 0088). A ficha a lista em `damageReactions`, já com os números.

```json
{ "type": "damage_reaction", "id": "uncanny_dodge", "name": "Uncanny Dodge", "trigger": "attack_hit", "reduce": { "kind": "halve" } }
{ "type": "damage_reaction", "id": "deflect_attacks", "name": "Deflect Attacks", "trigger": "attack_hit", "damageTypes": ["bludgeoning", "piercing", "slashing"], "reduce": { "kind": "roll", "dice": "1d10", "bonus": [{ "ability": "dex" }, { "perLevel": 1 }] } }
{ "type": "damage_reaction", "id": "stones_endurance", "name": "Stone's Endurance", "trigger": "damage", "reduce": { "kind": "roll", "dice": "1d12", "bonus": [{ "ability": "con" }] }, "resource": "giant_ancestry" }
{ "type": "damage_reaction", "id": "superior_hunters_defense", "name": "Superior Hunter's Defense", "trigger": "damage", "reduce": { "kind": "resistance" } }
```

- `trigger`: `attack_hit` (só no dano de uma jogada de ataque que acertou) ou `damage` (qualquer dano). `damageTypes`: só se o dano tiver um desses tipos.
- Nota 0117: `attackRange` (`melee` ou `ranged`) só no dano de um ataque desse alcance, e `weaponOnly` só de um ataque com arma, não de magia (Gloves of Missile Snaring).
- `reduce`: `halve` (o total pela metade, para baixo), `roll` (o total menos os dados e os `bonus` somados, até 0; um total negativo não aumenta o dano), `resistance` (Resistência ao tipo escolhido neste dano e, no combate, nos outros do tipo até o fim do turno; não soma com a que o alvo já tem) ou `flat` (o total menos a soma dos `bonus`, até 0: Slow Fall, 5 por nível; nota 0106).
- `strikeBack` (nota 0106): revida em quem causou o dano, o atacante do `attack_roll` da proposta, a até `within` ft (mais longe, recusado; sem a distância no mapa, nota). `damage` rola `dice` do `damageType` nele, como proposta para o mestre (Storm's Thunder); `attack` faz um ataque corpo a corpo com a arma escolhida no `damage.react`, que não conta na ação Attack (Retaliation). A reação precisa de `reduce`, de `strikeBack` ou dos dois; só com `strikeBack`, o dano da proposta não muda.
- `resource`: gasta um uso desse recurso. `note`: o que mais a reação permite, para a mesa (o redirecionamento do Deflect Attacks, que é um `feature_use` à parte).
- Uma por proposta; no combate, uma Reação por rodada (até o início do próximo turno do personagem). Não com Incapacitado.
- Um de mesmo `id` que vem depois substitui (Deflect Energy tira o limite de tipos).

### 3.39 `zero_hp`

Uso ao cair a 0 PV sem morrer na hora (nota 0089). A ficha lista em `zeroHp`, já com os PV.

```json
{ "type": "zero_hp", "id": "relentless_endurance", "name": "Relentless Endurance", "resource": "relentless_endurance", "hp": 1 }
{ "type": "zero_hp", "id": "relentless_rage", "name": "Relentless Rage", "resource": "relentless_rage", "hp": { "perLevel": 2 }, "save": { "ability": "con", "dc": 10, "step": 5 }, "whileFeature": "rage" }
```

- `resource`: gasta um uso. `hp`: os PV em vez de 0 (`BonusValue`, no mínimo 1; `perLevel` pelo nível da classe da fonte).
- `save`: antes, a salvaguarda do atributo contra `dc` mais `step` por uso já gasto do recurso (`step` padrão 0); na falha, o uso é gasto e o personagem continua a 0 PV. Na Relentless Rage, o recurso só conta os usos (máximo 20, volta no Descanso Curto).
- `whileFeature`: só se o estado dessa característica (o `buff` de um `feature_use`, a Rage) estava ativo ao cair; ele volta se o personagem recuperar PV.
- Quem decide é o dono ou o mestre, até a próxima mudança de PV. Um de mesmo `id` que vem depois substitui.

### 3.40 `roll_reaction`

Uso na rolagem de outra criatura, depois de vê-la no chat (notas 0090 e 0091). A ficha lista em `rollReactions`, com o dado do nível.

```json
{ "type": "roll_reaction", "id": "cutting_words", "name": "Cutting Words", "resource": "bardic_inspiration", "dice": { "byLevel": ["1d6", "…", "1d12"] }, "apply": "subtract", "rolls": ["attack", "check", "damage"], "reaction": true }
{ "type": "roll_reaction", "id": "improve_fate", "name": "Improve Fate", "resource": "improve_fate", "dice": "2d4", "apply": "choose", "rolls": ["attack", "check", "save"] }
{ "type": "roll_reaction", "id": "countercharm", "name": "Countercharm", "apply": "reroll", "advantage": true, "against": ["charmed", "frightened"], "rolls": ["save"], "reaction": true }
```

- `apply`: `subtract` (tira o rolado; no ataque e no teste, só depois de um sucesso), `choose` (soma ou tira, à escolha de quem usa) ou `reroll` (rola a salvaguarda que falhou de novo; sem `dice`, só com `rolls: ["save"]`; `advantage`: a nova rolagem tem Vantagem). `rolls`: o d20 de `attack`, `check` e `save`, ou o `damage`.
- `against`: só contra efeitos que impõem uma destas condições (as condições da falha da salvaguarda).
- `resource` (opcional): gasta um uso. `reaction`: gasta a Reação (uma por rodada no combate, com as reações ao dano, 3.38). `dice`: uma expressão ou `byLevel` pela escala da fonte; obrigatório, menos no `reroll`.
- Vale enquanto a consequência está pendente (a proposta de dano não foi aplicada). Uma vez por rolagem e parte (na salvaguarda forçada, por alvo). Na salvaguarda forçada, se o resultado vira, o Host desfaz a falha (condições e efeitos que ela impôs, dano) ou a aplica (nota 0091). O alcance e "que você vê" ficam com a mesa, como nota.
- Um de mesmo `id` que vem depois substitui.

### 3.41 `damage_absorption`

Só em traço de monstro (nota 0094): o dano do tipo vira cura (Acid, Fire e Lightning Absorption).

```json
{ "type": "damage_absorption", "damageType": "lightning" }
```

- Ao aplicar a proposta de dano, o monstro recupera PV iguais ao dano desse tipo **antes** das defesas (o golem tem Imunidade ao tipo, então o dano em si é 0). A cura entra antes do dano. O valor do mestre na proposta muda só o dano.

### 3.42 `zero_hp_save`

Só em traço de monstro (Undead Fortitude; nota 0094): ao cair a 0 PV por dano, o Host rola a salvaguarda; no sucesso, o monstro fica com 1 PV.

```json
{ "type": "zero_hp_save", "ability": "con", "dc": 5, "unlessDamageTypes": ["radiant"], "unlessCritical": true }
```

- CD = `dc` mais o dano aplicado. Não vale se o dano tiver um tipo de `unlessDamageTypes` ou vier de um Acerto Crítico (`unlessCritical`), com nota no chat.
- Só no dano aplicado pela proposta (o Host sabe os tipos e o crítico); o `hp.change` do mestre não rola.
- A salvaguarda vai ao chat como as outras: uma reação que vira o resultado (Cutting Words) derruba o monstro a 0 PV ou o devolve a 1 PV (`failure.zeroHp`, nota 0091).

### 3.43 `on_damage`

Só em traço de monstro (nota 0094): ao sofrer dano de um dos tipos, os efeitos valem no monstro até o fim do próximo turno dele (Aversion to Fire, Freeze).

```json
{ "type": "on_damage", "damageTypes": ["fire"], "effects": [{ "type": "disadvantage", "target": "attack.all" }, { "type": "disadvantage", "target": "check.all" }] }
{ "type": "on_damage", "damageTypes": ["cold"], "effects": [{ "type": "reminder", "on": "turn_start", "note": "Deslocamento 20 ft menor" }] }
```

- "Sofrer dano": o dano do tipo depois das defesas é maior que 0.
- Os efeitos entram no token como os de magia (`spellEffects`, seção "Efeitos num monstro"), com duração até o fim do próximo turno do monstro; um dano novo renova. Precisa do monstro no combate; fora dele, nota para o mestre.
- `effects`: `flat_bonus`, `advantage`, `disadvantage` ou `reminder` (o lembrete aparece no início do próximo turno, como o do Freeze).

### 3.44 `no_healing`

Só em traço de monstro (Swarm; nota 0094): não recupera PV nem ganha PV temporários.

```json
{ "type": "no_healing" }
```

- Vale nas curas que o Host aplica (magias, características, itens, `damage_absorption`, `turn_start_heal`), com nota no chat. O `hp.change` do mestre continua valendo (override).

### 3.45 `contact_damage`

Só em traço de monstro (nota 0094): dano em quem o acerta ou se agarra com ele (Corrosive Form, Barbed Hide).

```json
{ "type": "contact_damage", "on": "melee_hit", "dice": "1d8", "damageType": "acid" }
{ "type": "contact_damage", "on": "hit", "note": "Munição não mágica é destruída; arma não mágica sofre -1 cumulativo no ataque (destruída em -5)" }
{ "type": "contact_damage", "on": "grapple_turn_start", "dice": "1d10", "damageType": "piercing" }
```

- `on`: `melee_hit` (um ataque corpo a corpo, com arma ou magia, acerta o monstro), `hit` (qualquer ataque acerta) ou `grapple_turn_start` (no início do turno do monstro, em quem ele agarra e em quem o agarra: a condição Agarrado com `by`, posta por uma ação de monstro).
- `dice` e `damageType` juntos: o Host rola o dano, aplica as defesas de quem sofre e propõe ao mestre (entrada `trait_damage`). Sem eles, só o `note`, como lembrete no ataque.
- O que o Host não sabe vira lembrete: o ataque de monstro "corpo a corpo ou à distância", e quem agarra o monstro sem `by`.

### 3.46 `turn_start_roll`

Só em traço de monstro (Berserk; nota 0094): no início do turno, com o `when` valendo, o Host rola; com `min` ou mais, o estado entra no monstro e dura enquanto o `when` valer.

```json
{ "type": "turn_start_roll", "id": "berserk", "name": "Berserk", "dice": "1d6", "min": 6, "when": { "bloodied": true }, "note": "Ataca a criatura mais próxima que vê; sem ninguém ao alcance, um objeto" }
```

- `when` é obrigatório (com o estado do monstro: condições, Sangrando). Com o estado ativo, o Host não rola de novo; no início de cada turno, se o `when` não vale mais, o estado sai.
- O estado é um efeito no token com o lembrete `note` no início do turno; o mestre também o encerra.

### 3.47 `aura`

Só em traço de monstro (nota 0100): uma Emanação de `radius` ft em volta do monstro, pela distância no mapa (escolha do usuário).

```json
{ "type": "aura", "radius": 5, "on": "owner_turn_end", "damage": [{ "dice": "3d8", "type": "fire" }] }
{ "type": "aura", "radius": 20, "on": "turn_start", "save": { "ability": "wis", "dc": 21 }, "conditions": ["frightened"], "immuneOnSuccess": true, "enemiesOnly": true, "notWhileIncapacitated": true }
```

- `on: "owner_turn_end"`: no fim do turno do dono, o Host rola o `damage` uma vez e propõe o dano a cada criatura com alguma célula na Emanação (entrada `trait_damage`), como no Barbed Hide (nota 0094). Fire Aura, Heat Aura.
- `on: "turn_start"`: no início do turno de uma criatura na Emanação, o Host rola a salvaguarda (`save`); na falha, as `conditions` até o início do próximo turno dela, com `by` e `fromSave`. Fear Aura, Stench, Gibbering, Vile Appearance.
- `immuneOnSuccess`: quem já salvou contra esta aura deste monstro não rola mais (as 24 horas valem pela sessão: o Host procura o sucesso no chat). `enemiesOnly`: só o outro lado da mesa. `notWhileIncapacitated`: inativa com o dono Incapacitado. `underwaterOnly`: só com o dono debaixo d'água (o token marcado; Mucus Cloud, nota 0137).
- `note`: o que fica com a mesa (a tabela do 1d8 do Gibbering, só na falha; "só Bestas e Humanoides"; "só as que ele escolher", descartando as outras propostas).
- Desde a nota 0101:
  - `on: "owner_turn_end"` também aceita `save` sem dano (Mucus Cloud).
  - `on: "owner_death"`: quando o dono morre (por proposta ou pelo `hp.change` do mestre), a salvaguarda contra o `damage` de quem está dentro, com `onSuccess` (`half` no Death Burst e no Death Throes).
  - `on: "passive"`: os `effects` (os da seção "Efeitos num monstro": `advantage`, `disadvantage`, `flat_bonus`, `reminder`) valem nas rolagens do dono e dos aliados dele (o mesmo lado da mesa) dentro da Emanação (Aura of Authority).

```json
{ "type": "aura", "radius": 5, "on": "owner_death", "save": { "ability": "dex", "dc": 11 }, "damage": [{ "dice": "2d6", "type": "fire" }], "onSuccess": "half" }
{ "type": "aura", "radius": 10, "on": "passive", "notWhileIncapacitated": true, "effects": [{ "type": "advantage", "target": "attack.all" }, { "type": "advantage", "target": "save.all" }] }
```

### 3.48 `spell_boost`

Reforço de uma característica na magia que o personagem conjura (nota 0103). O motor aplica ao conjurar (`applySpellBoosts`, sobre as partes já resolvidas) e registra o que fez nas notas do `spell_cast`.

```json
{ "type": "spell_boost", "spell": { "classId": "cleric", "cantrip": true }, "bonus": { "kind": "damage", "ability": "wis" } }
{ "type": "spell_boost", "spell": { "classId": "wizard", "school": "evocation" }, "bonus": { "kind": "damage", "ability": "int", "once": true } }
{ "type": "spell_boost", "spell": { "slot": true }, "bonus": { "kind": "healing", "base": 2 } }
```

- `spell`: o filtro; todas as chaves presentes precisam valer. `spellId` (a magia), `classId` (a magia é truque ou magia dessa classe na ficha: "Cleric cantrip", "Wizard spell"), `school`, `cantrip` (truque) e `slot` (conjurada com um espaço de magia; não vale em ritual nem uso gratuito).
- `bonus.kind`:
  - `damage`: soma o modificador de `ability` à primeira expressão de dano de cada parte com dano (cada raio do Eldritch Blast). Com `once`, só a uma rolagem: na primeira parte com dano; se ela tem vários raios ou projéteis, só no primeiro (`bonusOnce` na parte). Modificador 0 ou menor não soma.
  - `half_on_miss`: só truques. O ataque que erra causa metade do dano, e a salvaguarda bem-sucedida também, sem outro efeito (Potent Cantrip).
  - `healing`: cada alvo de uma cura que restaura PV (não PV temporários nem a cura total) recupera `base` mais o círculo do espaço a mais (Disciple of Life).
  - `max_healing`: os dados dessa cura no máximo, antes do `healing` (Supreme Healing).
  - `self_heal`: uma parte de cura a mais, de `base` mais o círculo do espaço, para quem conjura aplicar em si se curou outra criatura (Blessed Healer).
  - `temp_hp`: numa magia com dano, uma parte de PV temporários de `times` vezes o modificador de `ability`, para você ou uma criatura a até 60 ft (Improved Blessed Strikes).
  - `range`: alcance a mais, `feet` mais `perLevel` vezes o nível da classe que concede, só em magias de 10 ft ou mais. Vai como nota (Eldritch Spear, Improved Elemental Fury).
  - `note`: só um texto no registro (Repelling Blast: empurrar fica com a mesa).
  - `die`: os dados do dano extra da marca (`target_damage` nas partes `buff`) passam a ter `sides` faces (Foe Slayer: o d6 do Hunter's Mark vira d10; nota 0105).
- A escolha `known_spell` (uma magia que o personagem já conhece pela classe, com `requires: "damage"` ou `"attack"`) gera este efeito com o `spellId` escolhido (Agonizing Blast, Repelling Blast, Eldritch Spear).

### 3.49 `extra_attack`

```json
{ "type": "extra_attack", "attacks": 2 }
{ "type": "extra_attack", "attacks": 2, "pactWeapon": true }
```

- Quantos ataques a ação Attack faz no seu turno (Extra Attack: 2; Two Extra Attacks: 3; Three Extra Attacks: 4). Vale o maior; sem efeito, 1. A ficha mostra em `attackAction` (nota 0104).
- `pactWeapon`: só com a arma do pacto (Thirsting Blade: 2; Devouring Blade: 3).
- O Host conta os ataques da ação Attack do personagem da vez no combate e avisa quando passa do limite, sem bloquear (escolha do usuário). Cada `extra_action` (Action Surge) soma mais uma ação.

### 3.50 `two_weapon_fighting`

`{ "type": "two_weapon_fighting" }`: o ataque extra da propriedade Light (Ação Bônus) soma o modificador de atributo ao dano. Sem ele, o modificador positivo sai (SRD 5.2.1, "Light"; nota 0104).

### 3.51 `pact_weapon`

```json
{ "type": "pact_weapon", "ability": "cha", "damageTypes": ["necrotic", "psychic", "radiant"] }
```

- Pode vincular uma arma corpo a corpo do inventário ao pacto (Pact of the Blade; nota 0104): a entrada ganha `pact: true`, uma por vez.
- Na arma vinculada: proficiência, `ability` entre os atributos do ataque e do dano (vale o maior), e os `damageTypes` à escolha no ataque, no lugar do tipo da arma (na ficha, `pact: true` e os outros tipos em `damageTypes`; nota 0105).

### 3.52 `attack_advantage`

```json
{ "type": "attack_advantage", "id": "precise_hunter", "name": "Precise Hunter", "against": { "markedBy": "hunters_mark" } }
{ "type": "attack_advantage", "id": "grappler", "name": "Grappler", "against": { "grappledByYou": true } }
{ "type": "attack_advantage", "id": "oathbow", "name": "Oathbow", "against": { "marked": "oathbow" }, "scope": "weapon" }
{ "type": "attack_advantage", "id": "studied_attacks", "name": "Studied Attacks", "against": { "missed": true } }
```

- Nota 0117: `against.marked` é o alvo que quem ataca marcou com essa marca de característica ou de item (a parte `mark`), e `scope: "weapon"` só vale nos ataques com a arma que concede (Oathbow).

Vantagem nos ataques do personagem contra certos alvos (nota 0105); a ficha lista em `attackAdvantages`, e o de mesmo `id` que vem depois substitui. O Host aplica no `attack.make`:

- `markedBy`: o alvo tem o efeito dessa magia conjurada por este personagem (Precise Hunter com o Hunter's Mark).
- `grappledByYou`: o alvo está Agarrado e quem agarrou foi o token deste personagem. Sem saber quem agarrou (a condição posta à mão), lembrete.
- `missed`: o ataque que erra deixa o efeito `studied` no combate, até o fim do próximo turno de quem atacou: Vantagem no próximo ataque dele contra a mesma criatura, que gasta o efeito (Studied Attacks). Fora do combate, nota.

### 3.53 `mastery_swap`

`{ "type": "mastery_swap", "masteries": ["push", "sap", "slow"] }`: num ataque com uma arma cuja maestria o personagem usa, troca a maestria por uma destas, só naquele ataque (Tactical Master; nota 0105). A ficha lista em `masterySwap`; o `attack.make` leva `mastery`.

### 3.54 `unarmed_damage_type`

`{ "type": "unarmed_damage_type", "damageTypes": ["force"] }`: o Ataque Desarmado pode causar um destes tipos no lugar do normal (Empowered Strikes; nota 0105). Na ficha, o ataque ganha `damageTypes` (os outros tipos à escolha, como a arma do pacto), e o `attack.make` leva `damageType`.

### 3.55 `hit_defense`

`{ "type": "hit_defense" }`: a criatura que acerta o personagem com uma jogada de ataque tem Desvantagem nos outros ataques contra ele até o fim do turno (Multiattack Defense; nota 0106). No combate, o acerto cria o efeito `defended`; fora dele, nada.

### 3.56 `ignore_resistance`

`{ "type": "ignore_resistance", "damageTypes": ["bludgeoning", "piercing", "slashing"] }`: o dano desses tipos dos ataques do personagem ignora a Resistência do alvo (Overcome Defenses; nota 0106). A Imunidade continua valendo.

### 3.57 `metamagic`

`{ "type": "metamagic", "option": "twinned", "name": "Twinned Spell", "resource": "sorcery_points", "cost": 1 }`: uma opção de Metamagic que o personagem conhece (nota 0109). `option`: `careful`, `distant`, `empowered`, `extended`, `heightened`, `quickened`, `seeking`, `subtle`, `transmuted` ou `twinned`. A de mesma `option` que vem depois substitui. Ao conjurar (`spell.cast` com `metamagic`), o motor confere o que a opção exige da magia e o Host gasta `cost` do recurso:
- `careful` e `heightened`: uma parte de salvaguarda. Na salvaguarda, os alvos escolhidos passam sozinhos e sem dano (até o modificador de CAR, mínimo 1), ou um alvo tem Desvantagem;
- `distant`: alcance em pés (dobra) ou Toque (30 ft), com nota;
- `extended`: duração de 1 minuto a menos de 24 horas, dobrada (nota), e Vantagem nas salvaguardas da Concentração;
- `quickened`: tempo de conjuração de uma ação, com nota da Ação Bônus;
- `subtle`: sem componentes, com nota;
- `transmuted`: o dano de ácido, frio, fogo, elétrico, veneno ou trovão vira o tipo escolhido;
- `twinned`: as partes um círculo acima, numa magia de círculo com `count` por círculo;
- `empowered` e `seeking`: não ao conjurar, mas depois da rolagem (`spell.metamagic`; nota 0110). `empowered` rola de novo até o modificador de CAR (mínimo 1) dados do dano de uma magia; `seeking`, o d20 de um ataque de magia que errou. Valem mesmo com outra opção usada na conjuração.

Numa magia só de texto, as opções que dependem das partes valem com nota. Uma opção por magia, salvo o `metamagic_boost`.

### 3.58 `metamagic_boost`

`{ "type": "metamagic_boost", "boost": "free_once_per_turn", "whileFeature": "innate_sorcery" }`: enquanto o estado da característica `whileFeature` está ativo (nota 0109), `second_option` permite duas opções na mesma magia (Sorcery Incarnate) e `free_once_per_turn` tira o custo da opção mais cara uma vez por turno, no turno de quem conjura (Arcane Apotheosis; fora do combate, com nota).

### 3.59 `slot_conversion`

`{ "type": "slot_conversion", "resource": "sorcery_points", "create": [{ "slotLevel": 1, "cost": 2, "minLevel": 2 }] }`: troca entre espaços e um recurso (Font of Magic; nota 0109). Um espaço gasto vira pontos iguais ao círculo, sem passar do máximo; os pontos criam um espaço de `slotLevel`, a partir de `minLevel` na escala da fonte. Os espaços criados somam no total do círculo e somem no descanso longo.

### 3.60 `feature_use_cost`

`{ "type": "feature_use_cost", "use": "innate_sorcery", "resource": "sorcery_points", "amount": 2 }`: quando os usos da característica `use` acabam, ela pode ser usada gastando `amount` deste recurso (Sorcery Incarnate; nota 0109). O último vale.

### 3.61 `overchannel`

`{ "type": "overchannel", "spell": { "classId": "wizard" }, "maxSlotLevel": 5, "backlash": { "die": 12, "damageType": "necrotic" } }`: ao conjurar uma magia do filtro `spell` (as chaves do `spell_boost`) com um espaço de 1º até `maxSlotLevel` círculo, que causa dano, quem conjura escolhe o dano máximo (`spell.cast` com `overchannel`; nota 0110). Os dados de dano da magia saem no máximo no turno em que ela foi conjurada. O primeiro uso desde o descanso longo não tem custo; do segundo em diante, quem conjura sofre `backlash`, tantos dados por círculo do espaço quanto o número do uso (2d12 por círculo no segundo, 3d12 no terceiro), ignorando Resistência e Imunidade, como proposta para o mestre. O último vale.

### 3.62 `slot_refund`

`{ "type": "slot_refund", "maxSlotLevel": 4, "die": 4 }`: ao conjurar com um espaço de até `maxSlotLevel` círculo, o Host rola um d`die`; se der o círculo do espaço, ele não é gasto (Free Casting; nota 0111). O último vale.

### 3.63 `free_cast`

`{ "type": "free_cast", "resource": "natural_recovery_spell", "source": "circle_of_the_land" }`: as magias de 1º círculo ou mais concedidas (`grant_spell`) pela fonte de id `source` (classe, subclasse ou talento) podem ser conjuradas sem espaço, gastando um uso do `resource` (Natural Recovery; nota 0111). Uma magia que já tem um uso sem espaço próprio fica com ele. Com `spellId`, só essa magia da fonte (Wild Companion: `{ "type": "free_cast", "resource": "wild_shape", "source": "druid", "spellId": "find_familiar" }`; nota 0119).

### 3.64 `rest_recovery`

`{ "type": "rest_recovery", "rest": "short", "exhaustion": 1 }` ou `{ "type": "rest_recovery", "rest": "long", "heroicInspiration": true }`: no fim de um descanso desse tipo, tira `exhaustion` níveis de Exaustão (Tireless) ou dá a Inspiração Heroica (Resourceful; nota 0112). Os níveis de vários somam.

### 3.65 `zero_hp_ward`

`{ "type": "zero_hp_ward", "mark": "gift_of_the_protectors", "resource": "gift_of_the_protectors", "hp": 1 }`: quem tem a marca `mark` deste personagem (a marca de um alvo ou as de vários) e cai a 0 PV sem morrer fica com `hp` PV, gastando um uso do recurso (Gift of the Protectors; nota 0112). O último vale.

### 3.66 `natural_20_damage`

`{ "type": "natural_20_damage", "ability": { "choice": "ability_score_increase" } }`: num ataque com 20 natural que acerta, dano extra igual ao valor do atributo (não o modificador), do tipo do primeiro dano do ataque (Overwhelming Strike; nota 0112). `ability` é fixo ou o atributo escolhido numa escolha `ability_score` da mesma fonte. O maior vale.

### 3.67 `ally_aura`

```json
{ "type": "ally_aura", "id": "aura_of_protection", "radius": 10, "effects": [{ "type": "flat_bonus", "target": "save.all", "value": { "ability": "cha", "min": 1 } }] }
{ "type": "ally_aura", "id": "aura_of_protection", "radius": 30 }
{ "type": "ally_aura", "id": "aura_of_protection", "enemyTurnStart": { "bonus": [{ "ability": "cha" }, { "proficiency": 1 }], "type": "radiant" } }
```

Aura de um personagem para os aliados (nota 0114): uma Emanação de `radius` ft em volta do token dele, pela distância no mapa, inativa com o dono morto ou Incapacitado. As de mesmo `id` se juntam: vale o maior raio (Aura Expansion), os `effects` somam (`flat_bonus`, `resistance` e `immunity`; Aura of Courage, Aura of Devotion) e o `flat_bonus` usa os números do dono. Os efeitos valem na ficha que o Host calcula para os aliados dentro (do mesmo lado da mesa) e nas salvaguardas que ele rola para um monstro aliado. `enemyTurnStart`: cada inimigo que começa o turno dentro sofre o dano (a soma dos bônus) do tipo, como proposta (Holy Nimbus, num `buff`). Uma aura sem raio em nenhuma fonte não vale. O próprio dono recebe os efeitos pelos efeitos dele, não pela aura.

### 3.68 `sculpt_spells`

`{ "type": "sculpt_spells", "spell": { "school": "evocation" } }`: nas magias do filtro (as chaves do `spell_boost`), quem conjura escolhe até 1 + o círculo da magia criaturas que passam sozinhas na salvaguarda e não sofrem dano no sucesso (`sculpt` no `spell.effect`; Sculpt Spells, nota 0114). O último vale.

### 3.69 `defense_against`

`{ "type": "defense_against", "range": "ranged", "ac": 2 }` ou `{ "type": "defense_against", "range": "ranged", "resistance": true, "weaponOnly": true }`: contra os ataques desse alcance (`melee` ou `ranged`), `ac` a mais na CA (Arrow-Catching Shield) e Resistência a todo o dano deles (Shield of Missile Attraction); `weaponOnly`: só ataques com arma, não os de magia (nota 0116). O Host aplica no ataque e deixa um lembrete no `attack_roll`.

### 3.70 `crit_immunity`

`{ "type": "crit_immunity" }`: um Acerto Crítico contra o personagem vira um acerto normal (Adamantine Armor; nota 0116).

### 3.71 `hit_die_healing`

`{ "type": "hit_die_healing", "double": true }` ou `{ "type": "hit_die_healing", "maximum": true }`: a cura de um Dado de Vida (no descanso curto ou numa característica, como o Lifedrinker) vale o dobro (Periapt of Wound Closure) ou usa o dado no máximo (Potion of Vitality; nota 0116).

### 3.72 `severed_limb`

`{ "type": "severed_limb", "monsterId": "troll_limb", "damageType": "slashing", "min": 15 }`: no fim de qualquer turno em que o monstro está Sangrando (com PV) e sofreu `min` ou mais de dano `damageType` naquele turno, um membro cai no espaço dele e vira uma criatura do bloco `monsterId`, que age logo depois dele; o monstro ganha 1 nível de Exaustão por membro perdido, e os membros crescem de novo (a Exaustão deles sai) quando ele recupera PV (Loathsome Limbs do Troll; nota 0120). Só de monstro.

### 3.73 `known_form`

`{ "type": "known_form", "monsterId": "wolf" }`: uma forma de Fera conhecida para o Wild Shape (nota 0121). Vem da escolha `beast_form`, que lista as Feras do compêndio dentro do limite do nível atual na escala da fonte (`limits`: o Nível de Desafio máximo e se pode ter voo; o druida: ND 1/4 sem voo no 2, ND 1/2 no 4 e ND 1 com voo no 8), conferida no fim pelo nível final. A ficha lista as formas em `knownForms`.

### 3.74 `spell_reflection`

`{ "type": "spell_reflection", "spellIds": ["magic_missile"], "rangedSpellAttacks": true, "die": 6, "reflectOn": 6 }`: as magias `spellIds` e as partes de ataque de magia à distância (`rangedSpellAttacks`) não afetam o monstro; o Host rola um d`die` por alvo em cada uso e, com `reflectOn` ou mais, a magia vai para quem conjurou (Reflective Carapace do Tarrasque; nota 0138). `reflectOn` cabe no dado, e alguma magia precisa refletir. Só de monstro.

### 3.75 `death_ward`

`{ "type": "death_ward", "hp": 1 }`: a primeira vez que a criatura cairia a 0 PV (mesmo com dano massivo), fica com `hp` PV, e o ajuste ou o efeito de magia que o traz acaba (Death Ward; nota 0139). Vale na ficha do personagem e nos efeitos de um token de monstro. A morte instantânea sem dano fica com o mestre.

### 3.76 `d20_penalty`

`{ "type": "d20_penalty", "value": 4, "wanes": "long_rest" }`: -`value` em todos os Testes d20 (ataques, salvaguardas, testes de atributo e perícia, iniciativa e Salvaguardas contra a Morte), somado à Exaustão, sem mudar o deslocamento. Com `wanes`, o Host baixa 1 no fim de cada descanso longo, e o ajuste sai no 0 (voltar dos mortos: Raise Dead, Resurrection; nota 0139). Só na ficha de personagem.

### 3.77 `max_healing`

`{ "type": "max_healing" }`: a cura recupera o máximo possível: os dados da cura de magia, de característica e de item, e os Dados de Vida, saem no máximo (Beacon of Hope; nota 0140). Não vale nos PV temporários. Vale na ficha do personagem e nos efeitos de um token de monstro.

### 3.78 `mirror_image`

`{ "type": "mirror_image", "images": 3, "hitOn": 3 }`: duplicatas ilusórias (Mirror Image; nota 0141). Em cada acerto de uma rolagem de ataque, o Host rola um d6 por duplicata; com `hitOn` ou mais em algum, uma duplicata leva o golpe e some (o ataque vira erro). Sem duplicatas, o efeito acaba. Quem ataca Cego, ou com Blindsight ou Truesight, não é enganado. Vale na ficha do personagem e nos efeitos de um token.

### 3.79 `sanctuary`

`{ "type": "sanctuary", "dc": 15 }`: santuário (Sanctuary; nota 0141). Quem ataca a criatura, ou a mira com uma magia de dano sem área, faz a salvaguarda de SAB contra `dc` e, na falha, perde o ataque ou o alvo. Nos dados, sem `dc`: o Host põe a CD de quem conjura ao aplicar. Acaba quando a criatura protegida ataca ou conjura. Vale na ficha do personagem e nos efeitos de um token.

### 3.80 `revealed`

`{ "type": "revealed" }`: a criatura não se beneficia de Invisível (Faerie Fire; nota 0142). A condição continua na lista, mas não vale nas rolagens dela, nas contra ela nem na visão do mapa. Vale na ficha do personagem e nos efeitos de um token.

### 3.81 `condition_ward`

`{ "type": "condition_ward", "conditions": ["charmed", "frightened"], "from": ["fiend", "undead"] }` ou `{ "type": "condition_ward", "conditions": ["paralyzed", "restrained"], "magical": true }`: a criatura não ganha as condições vindas de criaturas dos tipos de `from` (Protection from Evil and Good) ou de magias e efeitos mágicos (`magical`; Freedom of Movement). Pelo menos um dos dois. O Host sabe a origem nas magias (o tipo de quem conjurou, mágica), nos itens (mágica) e nas ações de monstro (o tipo do bloco); sem ela (o `condition.add` do mestre), não barra. Só como efeito de magia (nota 0142).

### 3.82 `hit_retaliation`

`{ "type": "hit_retaliation", "from": ["fiend", "undead"], "ability": "con", "dc": 17, "conditions": ["blinded"] }`: quem acerta a criatura com um ataque corpo a corpo, se for de um tipo de `from` (sem `from`, qualquer um), faz a salvaguarda contra `dc` e, na falha, fica com as condições até o fim do próximo turno dele (Holy Aura; nota 0142). Nos dados, sem `dc`: o Host põe a CD de quem conjura ao aplicar. Sem saber o alcance do ataque ou o tipo de quem atacou, vira lembrete. Só como efeito de magia.

### 3.83 `damage_penalty`

`{ "type": "damage_penalty", "dice": "1d8" }`: a criatura tira os dados do dano dos seus ataques (Ray of Enfeeblement: "subtracts 1d8 from all its damage rolls"; nota 0142). O Host rola a cada ataque que causa dano, com nota; o primeiro grupo de dano não fica abaixo de 0. O dano fora das jogadas de ataque fica com o mestre. Só como efeito de magia.

`{ "type": "damage_penalty", "dice": "1d4", "weapon": true, "minimum": 1 }` (nota 0143; Reduce, Potion of Diminution): `weapon`, só nos ataques com arma, desarmados e de monstro (o bloco não separa arma de ataque natural); `minimum`, o total do dano não fica abaixo dele ("can't reduce the damage below 1").

### 3.84 `size_change`

`{ "type": "size_change", "steps": 1 }` (nota 0143; Enlarge/Reduce, Potion of Growth, Potion of Diminution): o tamanho da criatura muda `steps` categorias (1 ou −1). O Host muda o token no mapa, preso entre Tiny e Gargantuan, e o devolve quando o efeito sai; os efeitos somados ficam presos em uma categoria (Enlarge e Reduce se anulam). As formas põem o tamanho de base e o efeito entra por cima. A ficha não muda de tamanho: o espaço é do token.

### A forma ativa (nota 0121)

Com uma forma ativa (Wild Shape, Shapechange), a ficha usa o bloco da criatura por cima do cálculo:
- FOR, DES e CON do bloco; INT, SAB e CAR também, sem `keepMental` (Polymorph);
- a salvaguarda ou perícia publicada no bloco, quando é maior que a calculada;
- a CA do bloco como base (as fórmulas de CA não valem; os bônus e mínimos, sim);
- os deslocamentos do bloco (os bônus da espécie não valem; os de magia e característica, sim);
- o tamanho, as defesas e os sentidos do bloco (os `effects` dele);
- sem ataques da ficha: os ataques são as ações do bloco, pelo token;
- sem `keepItems`, os itens se fundem à forma: nenhum efeito, armadura ou escudo de item conta.

### Efeitos numa arma

Um ajuste com `weapon` (o `instanceId` do inventário) vale como se os efeitos fossem do próprio item (nota 0063): `attack.weapon` e `damage.weapon` (Magic Weapon), `base_override` e os efeitos com `scope: "weapon"`.

### Efeitos num monstro

Um token de monstro guarda os efeitos de magia em `spellEffects` (nota 0062). O bloco publicado fica intacto. Valem por cima dele, sem `when`: `flat_bonus` inteiro em `ac`, `initiative`, `save.*` e `attack.*`; `advantage`, `disadvantage` e `d20_bonus`; `resistance`, `vulnerability` e `immunity`; `minimum_ac`, `attacks_against`, `reminder`, `death_ward` (nota 0139), `max_healing` (nota 0140), `mirror_image` e `sanctuary` (nota 0141), `revealed`, `condition_ward`, `hit_retaliation` e `damage_penalty` (nota 0142), `size_change` e o `extra_damage` sem `scope`, que entra em toda ação de ataque do bloco (nota 0143). Com `when`, só `advantage` e `disadvantage` em `attack.*` com `{ "attackAbility": … }`: o bloco não diz o atributo do ataque, então viram lembrete no ataque do monstro (Ray of Enfeeblement). O resto fica com o mestre, com nota.

Os efeitos dos **traços do bloco** (nota 0093) valem nas rolagens do Host com `when`: `advantage`, `disadvantage` e `d20_rule` nos ataques, salvaguardas e iniciativa do monstro (Magic Resistance, Pack Tactics, Bloodied Frenzy), e `attacks_against` nos ataques contra ele (Blurred Form). O `when` é avaliado com o estado do monstro, a rolagem e, no ataque, o alvo e o mapa; o que o Host não sabe, ou tem `note`, vira lembrete (Sunlight Sensitivity). O `minimum_total` pelo valor de um atributo fica com o mestre.

Os traços que reagem ao dano e ao turno (nota 0094) são só de monstro: `damage_absorption`, `zero_hp_save`, `on_damage`, `no_healing`, `contact_damage`, `turn_start_roll`, `aura` (nota 0100), `severed_limb` (nota 0120), `spell_reflection` (nota 0138) e o `turn_start_heal` com `fromZero` e `suppressedBy`. Numa ficha de personagem, a ficha não os usa.

## 4. Ordem de cálculo da ficha

1. Valores base dos atributos (lista de escolhas: ASIs do antecedente e de talentos e aumentos fixos de classe, como Primal Champion).
2. `ability_increase` (com o teto de cada um), depois `set_minimum_score`.
3. Modificadores, bônus de proficiência (pelo nível de personagem, mais `flat_bonus` em `proficiency_bonus`) e proficiências (`grant_proficiency`).
4. `set_base_ac` (maior fórmula) + `flat_bonus` em `ac`, e por fim `minimum_ac`.
5. Demais `flat_bonus`, `half_proficiency`, deslocamentos (`grant_speed`), sentidos, resistências e imunidades.
6. Condições (incluindo exaustão) por último, e derivação do perfil de visão (`vision`: `blinded` e `unconscious` zeram sentidos baseados em visão, preservando `blindsight` e `tremorsense`).

Cada número da ficha guarda a lista de contribuições com a fonte de cada uma, para a UI mostrar a conta completa.

### Quais alvos cada rolagem consulta

| Rolagem | `flat_bonus` / `advantage` / `disadvantage` em |
|---|---|
| Salvaguarda de X | `save.X`, `save.all` |
| Perícia S (atributo X) | `skill.S`, `check.X` |
| Iniciativa | `initiative`, `check.dex` (iniciativa é um teste de DES) |
| Passiva de S | total da perícia S (com ±5 por vantagem/desvantagem) + `passive.S` |
| Ataque com arma do tipo K | `attack.K`, `attack.all` (bônus planos só em `attack.K`); dano em `damage.K` |
| Ataque mágico | `attack.spell`; CD em `spell_save_dc` |
| Salvaguarda contra a Morte | `death_save`, `save.all` (é uma salvaguarda; não usa atributo) |

Um `d20_rule` (e um `d20_bonus`) também casa com `d20_test` em toda rolagem, com `check.all` em todo teste de atributo (perícias e iniciativa) e com `check.proficient` nos testes de perícia com proficiência.

### Rolagem d20 (`rollD20`)

O motor rola os Testes d20 com o RNG injetado (`engine/dice.ts`) e registra cada passo, nesta ordem:

1. Rola um d20, ou dois com Vantagem ou Desvantagem (`mode` da ficha).
2. `reroll`: rola de novo cada dado que mostrou `on`.
3. Mantém o maior (Vantagem) ou o menor (Desvantagem). Esse é o resultado natural: 20 natural (ou `count_as_20`, ou `crit_range` no ataque) é crítico; 1 natural é falha crítica.
4. `minimum_die` sobre o dado mantido.
5. Soma o modificador da ficha (que já inclui a Exaustão) e os dados de `d20_bonus` (3.25), rolados.
6. `minimum_total`.
7. Contra uma CD: sucesso se o total alcança a CD, ou sempre com `auto_success`.

O resultado de cada ataque contra a CA (20 natural sempre acerta, 1 natural sempre erra) e as consequências da Salvaguarda contra a Morte são resolvidos pelo executor do Host; `rollD20` informa o natural, o total e se foi crítico.

### Efeitos gerados pelo próprio motor (regras do SRD, não dados)

- Armadura sem treinamento: `disadvantage` em `save.str`, `save.dex`, `check.str`, `check.dex` e nos ataques com arma, e a criatura não pode conjurar.
- Escudo sem treinamento: os efeitos do escudo são ignorados.
- Armadura com exigência de FOR não atendida: −10 ft de deslocamento.
- Arma Pesada com o atributo de ataque abaixo de 13: `disadvantage` no ataque.
- Exaustão: −2 × nível nos testes d20 e −5 ft × nível no deslocamento.

O motor implementa essas regras em `engine/sheet.ts`; o detalhamento está em `docs/decisions/0005-motor-da-ficha-derivada.md`.

## Resolução declarativa de teleporte em magias

Em `Spell.resolution`, a parte `{ "kind": "teleport", "subject": "self", "distanceFeet": 30, "requiresSight": true, "requiresUnoccupiedSpace": true }` resolve teleporte próprio, sem despacho pelo nome da magia. `distancePerSlotFeet` é um acréscimo inteiro positivo opcional por círculo acima do nível base (até 10000 ft de alcance total no círculo 9); não se aplica a truques. `timing` permite selecionar execução inicial (`cast`) ou posterior (`manual`); a parte só é usada uma vez por conjuração. `animation` aceita as configurações declarativas descritas em [teleportation.md](teleportation.md). O motor calcula o alcance resolvido; o Host valida o destino e o cliente apenas apresenta a prévia e os efeitos visuais. O [protocolo](network-protocol.md) define a intenção e o resultado.

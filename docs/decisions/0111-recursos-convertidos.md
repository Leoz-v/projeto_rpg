# 0111 — Recursos convertidos

## Contexto

O 12d fecha a frente de características (nota 0092). Restavam 22 itens no backlog. A divisão escolhida pelo usuário em 02/12/2026 tem três PRs:
- **12d1 (esta nota):** os recursos convertidos;
- **12d2:** o descanso, o preparo e a cura, com os dois restos do 12b;
- **12d3:** as áreas.

O 12d1 cobre as características que trocam espaços de magia por usos e o contrário, ou recuperam espaços:
- **Font of Inspiration:** um espaço devolve uma Bardic Inspiration;
- **Wild Resurgence:** um espaço devolve um Wild Shape, sem usos e uma vez por turno; um Wild Shape cria um espaço de 1º círculo, uma vez por descanso longo;
- **Nature Magician** (Archdruid): usos de Wild Shape viram um espaço, 2 círculos por uso;
- **Magical Cunning** e **Eldritch Master:** a metade dos espaços de Pacto, ou todos;
- **Arcane Recovery** e **Natural Recovery:** espaços escolhidos no descanso curto, somando até a metade do nível;
- **Natural Recovery:** também uma Circle Spell sem espaço, uma vez por descanso longo;
- **Free Casting:** um d4 igual ao círculo devolve o espaço;
- **Divine Sense:** o uso do Channel Divinity do paladino que faltava.

Escolha do usuário: o Arcane Recovery e o Natural Recovery são um botão durante o descanso curto, como o Sorcerous Restoration (nota 0109).

## Decisão

- **No `feature_use`** (docs/effects-spec.md, 3.30):
  - `slotCost`: o uso custa um espaço de magia escolhido por quem usa, entre `minLevel` e `maxLevel`;
  - `whenEmpty`: só sem usos daquele recurso;
  - `oncePerTurn`: uma vez em cada turno, no combate (fora das características usadas num ataque).
- **Partes novas:**
  - `spend`: gasta usos de outro recurso;
  - `create_slot`: um espaço de `level`, ou com `perUse`, `levels` círculos por uso gasto, quantos quem usa escolher;
  - `recover_slots`: os espaços de Pacto (`half` ou `all`), ou os escolhidos somando até `levels` círculos, nenhum acima de `maxSlotLevel`.
  - O espaço criado usa o `created` do Font of Magic (nota 0109) e some no descanso longo.
- **Efeitos novos:**
  - `slot_refund` (3.62, Free Casting);
  - `free_cast` (3.63, Natural Recovery): as magias de 1º círculo ou mais concedidas por uma fonte, sem espaço, com um uso do recurso.
- **Eldritch Master** é um `feature_use` com o mesmo id do Magical Cunning, que substitui o anterior e recupera todos.
- **No motor:** `recoverPactSlots`, `recoverChosenSlots`, `withCreatedSlot` e `withSpentSlot` em `rules-engine/spell-slots`.
- **No Host:**
  - as partes trabalham sobre os usos e os espaços já mudados pelo custo, para várias trocas na mesma intenção (gastar o Wild Shape e criar o espaço);
  - um uso que só recupera usos é recusado quando não há nada gasto, para não desperdiçar o espaço;
  - `latestSpent` foi para `resources.ts`, para os usos não importarem a conjuração.
- **Protocolo:** `slot` e `slots` no `feature.use`, `PROTOCOL_VERSION = 70`.

## Alternativas descartadas

- **O Arcane Recovery no painel de espaços,** ao lado do Font of Magic: o usuário preferiu o botão no descanso curto, como o Sorcerous Restoration.
- **Recuperar os espaços sozinho no fim do descanso curto:** gastaria o uso por descanso longo quando o jogador talvez quisesse guardar.
- **Um efeito só para cada característica** (Font of Inspiration, Wild Resurgence…): as partes genéricas cobrem todas e servem ao editor de conteúdo.
- **Free Casting como uma parte de característica:** é automático em toda conjuração, então é um efeito da ficha.

## Limites conhecidos

- **Nature Magician:** o espaço sai do círculo pedido (2 por uso, até o 9º); a mesa confere se faz sentido nesse nível.
- **Wild Resurgence:** o "uma vez por turno" só é conferido no combate.
- **Natural Recovery:** a magia sem espaço vale para todas as magias de 1º círculo ou mais do terreno escolhido, como diz o texto.
- **Os usos sem ação:** "Nenhuma" fica no campo da ação; a mesa decide o momento.

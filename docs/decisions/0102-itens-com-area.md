# 0102 — Itens com área

## Contexto

Último PR da frente de áreas (nota 0092). Sobravam:
- itens com área: Horn of Blasting, Mace of Terror, Pipes of Haunting, Rod of Rulership, Javelin of Lightning, Wind Fan e Necklace of Fireballs;
- características de classe com área;
- efeitos de cena: escuridão, fumaça, luz, terreno.

## Decisão

- **O uso de item ganha `area` e `charges`.** A área vale para o gabarito; as cargas são gastas a cada uso, e sem elas o uso é recusado antes de agir.
  - "Cada criatura à sua escolha a até 30 ft" é uma Emanação: o gabarito marca todos, e quem usa desmarca.
  - O Javelin of Lightning é uma Linha de 120 × 5 ft, posicionada até o alvo.
- **O gabarito aceita a origem "item do inventário"** (`characterId`, `instanceId`), e o `item.use` leva o `templateId`. Quem usa clica em "Área no mapa" no formulário do item.
- **Magias de item:**
  - O Wind Fan conjura Gust of Wind sem cargas: o `item.cast` passa a aceitar um item sem cargas quando a magia custa 0.
  - O Necklace of Fireballs tem as contas como cargas (até 9, já que o colar começa com 1d6 + 3). Cada conta a mais sobe um círculo da Fireball, o que dá o +1d6 por conta até 12d6.
- **O importador lê as cargas ditas no plural** ("These pipes have 3 charges and regain 1d3"). Com isso entram as cargas do Pipes of Haunting, do Pipes of the Sewers, das Winged Boots e dos Eyes of Charming ("regains all").
- **Área livre do mestre:** na caixa de áreas do mapa, o mestre escolhe a forma e o tamanho e posiciona um gabarito que dura (o Cone, a Linha e a Emanação partem do token selecionado). É o caminho dos efeitos de cena: a escuridão do Darkmantle, a fumaça da Eversmoking Bottle, o terreno do Gibbering Mouther. Esses saem do backlog para o mestre.
- **Características com área vão para a frente de características.** O Sculpt Spells, a Aura Expansion, o Holy Nimbus, o Land's Aid e o Nature's Sanctuary dependem de recursos da classe e de auras em aliados, que são dessa frente.

## Alternativas descartadas

- **Contar as contas do colar à parte:** as cargas já têm a mecânica de gastar, mostrar e subir círculo.
- **Deixar a escolha "à sua escolha" para o Host:** quem escolhe é quem usa. Os alvos vêm marcados pela área e ele desmarca.

## Limites conhecidos

- O Gust of Wind não tem resolução estruturada: o Wind Fan conjura, mas a área fica como texto (o mestre pode usar a área livre).
- A chance de quebrar (Horn of Blasting, Wind Fan) e o "uma vez até o amanhecer" do Rod of Rulership ficam como nota.
- O número inicial de contas do colar (1d6 + 3) é do mestre: o máximo é 9, e ele gasta as que faltam.

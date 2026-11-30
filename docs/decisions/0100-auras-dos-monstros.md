# 0100 — Auras dos monstros

## Contexto

Terceiro PR da frente de áreas (notas 0092, 0098 e 0099). Seis traços de monstro são auras, em 10 blocos:
- **Dano no fim do turno do monstro:** Fire Aura (Azer, Balor, Fire Elemental, Salamander) e Heat Aura (Remorhaz).
- **Salvaguarda de quem começa o turno perto:** Fear Aura (Pit Fiend), Stench (Ghast, Hezrou), Gibbering (Gibbering Mouther) e Vile Appearance (Sea Hag).

Escolha do usuário: as auras são automáticas, pela distância no mapa; fora do mapa, viram lembrete.

## Decisão

- **Efeito `aura`** (`docs/effects-spec.md`, 3.47). Tem:
  - o raio da Emanação;
  - o momento: `owner_turn_end`, com `damage`, ou `turn_start`, com `save`;
  - as condições na falha, até o início do próximo turno do alvo;
  - `immuneOnSuccess`, `enemiesOnly`, `notWhileIncapacitated` e `note`.
  O importador monta a aura pelo texto, com os números de cada bloco (uma curadoria agora pode ser uma função do texto).
- **Quem está na aura:** é a Emanação do gabarito (`rules-engine/areas`), a mesma geometria da nota 0098: alguma célula do espaço dentro.
- **Dano no fim do turno do dono:** rolado uma vez, proposto a cada criatura (`trait_damage`), como no Barbed Hide. "As que ele escolher" (Azer, Salamander) fica como nota: o mestre descarta as outras propostas.
- **Salvaguarda no início do turno de quem está dentro:** vai pela `rollSaves`, com a entrada `save_roll`. As reações dos outros (Cutting Words, Countercharm) valem nela, e as condições levam `fromSave`, `by` e a duração até o próximo turno. A nota (a tabela do 1d8 do Gibbering) só vai ao chat na falha.
- **Imunidade de 24 horas:** sem estado novo. O Host procura no chat um sucesso contra esta aura deste monstro, pelo rótulo "Fear Aura (Pit Fiend)". Na mesa, as 24 horas valem pela sessão.
- **`Effect` como união com nome:** o tipo novo fez o estado da sessão passar do tamanho que o compilador escreve nas declarações (TS7056). O `Effect` passa a ser uma união escrita com nome (`type Effect = … | …`), e o `EffectSchema` é anotado com ela. O compilador cita `Effect` pelo nome em vez de expandir a união em cada lugar que tem efeitos. Isso resolve de vez, e não só para este efeito.

## Alternativas descartadas

- **Lembrete no início do turno:** o usuário escolheu o automático. A distância já está no mapa, e a salvaguarda é a mesma das magias.
- **Guardar a imunidade num campo do token:** seria estado novo para algo que o chat já registra. A sessão é a janela natural das 24 horas.
- **Reduzir o `on_damage` ou o tamanho do estado à mão de novo** (nota 0094): só adiava o problema a cada efeito novo.

## Limites conhecidos

- "Que pode ver a forma verdadeira" (Vile Appearance) e "Bestas e Humanoides" ficam como nota.
- O Gibbering não rola o 1d8 da tabela: a nota diz o que rolar.
- Uma criatura que entra na aura no meio do turno só rola no início do próximo turno dela.

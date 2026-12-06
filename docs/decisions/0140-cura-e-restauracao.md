# 0140 — Cura e restauração

## Contexto

Segunda metade do primeiro grupo do 23g, a revisão das entradas deixadas com o mestre. A primeira é a nota 0139.

O que o SRD 5.2.1 diz das magias deste PR:
- **Beacon of Hope:** os alvos recuperam o máximo possível de qualquer cura.
- **Vampiric Touch:** no acerto, quem conjura recupera metade do dano Necrótico causado.
- **Heroes' Feast:** os PV máximos sobem 2d10, e o alvo ganha os mesmos PV.
- **Mass Heal:** até 700 PV divididos à escolha entre os alvos; acabam Cego, Surdo e Envenenado.
- **Lesser Restoration:** acaba uma condição: Cego, Surdo, Paralisado ou Envenenado.
- **Greater Restoration:** acaba um efeito entre estes:
  - 1 nível de Exaustão;
  - Enfeitiçado ou Petrificado;
  - uma maldição (inclusive a sintonização com um item amaldiçoado);
  - a redução de um valor de atributo;
  - a redução dos PV máximos.
- **Remove Curse:** acabam todas as maldições da criatura. A de um item amaldiçoado fica, mas a sintonização com ele se rompe.

Até aqui, o mestre aplicava tudo isso à mão: o Beacon de cabeça, o Vampiric Touch na tela de PV, e as restaurações tirando condições e ajustes.

## Decisão

- **Motor:**
  - a parte de magia `cure`, com `options` (uma é escolhida). Cada opção tem um destes: `conditions`, `exhaustion`, `curses` (`one` ou `all`) ou `hpMax`;
  - `drain: 'half'` na parte `attack`, `split` na `heal` e `hpMax` (dados) no `buff`;
  - o efeito `max_healing` (3.77): a ficha ganha `maxHealing`, e os Dados de Vida saem no máximo;
  - em `restoration.ts`: `splitHealingProblem`, `drainedHealing` e `exhaustionAfterCure`.
- **Dados:** as sete magias são curadas em `spell_resolution.py`, e o `import_spells.py` confere o texto das partes novas.
  As entradas saem do backlog. Ficam com o mestre a redução dos valores de atributo (o Host não a guarda) e a sintonização com o item amaldiçoado.
- **Host (protocolo 97, sem migração):**
  - **`cure`:** a opção pelo `option` do `spell.effect`. Ela tira condições ou níveis de Exaustão, acaba com as maldições do personagem (todas, ou a primeira) ou tira os ajustes que só reduzem os PV máximos (o da maldição da múmia, nota 0137).
  - **A cura máxima** vale para o alvo que tem o efeito, em toda cura que passa pela cura de magia, característica ou item, e nos Dados de Vida.
  - **O Mass Heal** recebe `amounts`, um valor por alvo, até o total.
  - **O Heroes' Feast** rola os PV máximos por alvo e os soma no efeito da magia. O dano não muda, então os PV sobem junto.
  - **O Vampiric Touch** cura quem conjurou ao aplicar a proposta do ataque, pela metade do valor aplicado (o que o mestre confirmou).
- **Tela:**
  - a parte "Restaurar", com a escolha da opção;
  - no Mass Heal, um campo de PV por alvo, com o total;
  - os resumos novos das partes.

## Alternativas descartadas

- **Curar no Vampiric Touch ao rolar o ataque:** o dano ainda é proposta; o mestre pode mudá-lo ou descartá-lo.
- **Escolher qual maldição a Greater Restoration acaba:** um campo a mais no `spell.effect` só para isso; acaba a primeira, e outra conjuração acaba a próxima (com nota).
- **Os PV máximos do Heroes' Feast como ajuste à parte:** sairiam do efeito da magia; no mesmo efeito, acabam juntos.

## Limites conhecidos

- **A redução de valores de atributo** e a sintonização com o item amaldiçoado ficam com o mestre (partes no backlog).
- **Num monstro**, as maldições, os PV máximos que a restauração devolveria e os do Heroes' Feast ficam com o mestre (nota).
- **As 24 horas do Heroes' Feast** e a hora do banquete ficam com a mesa, como a duração dos outros efeitos de magia.
- **O dano do Vampiric Touch** é todo Necrótico: a metade vale sobre o total aplicado.

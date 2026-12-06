# 0139 — De volta da morte

## Contexto

O 23g revisa as entradas deixadas com o mestre (`gm`) no backlog. O plano foi aprovado pelo usuário (06/12/2026) em quatro PRs: vida e cura, ataque e defesa, salvaguardas em etapas, e itens. Cerca de 330 entradas continuam com o mestre: utilidade, movimento, narrativa e cena.

Ao começar, o primeiro grupo foi dividido em dois, porque juntava duas máquinas diferentes:
- **23g1a, de volta da morte:** esta nota;
- **23g1b, cura e restauração:** Beacon of Hope, Vampiric Touch, Heroes' Feast, Mass Heal, Lesser e Greater Restoration, Remove Curse.

O que o SRD 5.2.1 diz das magias deste PR:
- **Spare the Dying:** a criatura com 0 PV, viva, fica Estável.
- **Revivify:** quem morreu há até 1 minuto volta com 1 PV.
- **Raise Dead:** quem morreu há até 10 dias volta com 1 PV; os venenos são neutralizados. O alvo tem -4 nos Testes d20, e a penalidade cai 1 a cada descanso longo.
- **Resurrection:** até um século, volta com todos os PV, com a mesma penalidade. Reviver quem morreu há 365 dias ou mais custa a quem conjura.
- **True Resurrection:** até 200 anos, todos os PV, e acaba com os venenos, os contágios e as maldições.
- **Death Ward:** a primeira vez que o alvo cairia a 0 PV, fica com 1 PV, e a magia acaba.
- **Aura of Life:** o aliado com 0 PV que começa o turno na aura recupera 1 PV.

Antes, o mestre mexia à mão nos PV e nas Salvaguardas contra a Morte, e a penalidade não existia na ficha.

## Decisão

- **Motor:**
  - a parte de magia `revive`: `mode` (`stabilize` ou `revive`), `hp` (`full`: todos), `diedWithin`, `penalty`, `endConditions` e `endAfflictions`;
  - os efeitos `death_ward` (3.75) e `d20_penalty` (3.76);
  - `atZero` no `turn_start_heal`;
  - em `death.ts`: `reviveProblem`, `stabilized`, `revivedHp` e `wanedPenalty`.

  A penalidade entra em todos os Testes d20 junto da Exaustão, sem mudar o deslocamento.
- **Dados:**
  - **`spell_resolution.py`:** as cinco magias ganham a parte `revive`, o Death Ward um `buff` com `death_ward` e a Aura of Life o `turn_start_heal` com `atZero`. O "neutralizes any poison" conta como o fim de Envenenado;
  - **`import_spells.py`:** confere o texto da parte nova;
  - **backlog:** as entradas saem; ficam as partes que continuam com o mestre.
- **Host (protocolo 96, sem migração):**
  - **`spell.effect` com `revive`:**
    - estabilizar exige 0 PV sem morrer e deixa Estável;
    - reviver exige o morto e o devolve com os PV, sem Inconsciente e com as salvaguardas zeradas;
    - com `penalty`, o ajuste "de volta dos mortos" entra no personagem. No descanso longo, o valor cai 1, e o ajuste sai no 0;
    - o prazo da morte vira nota para a mesa.
  - **O Death Ward** vale no dano do personagem e do token de monstro, antes do Gift of the Protectors e mesmo com dano massivo. O efeito sai com o motivo novo `triggered`.
  - **A Aura of Life:** o personagem com 0 PV recupera 1 PV no início do turno, no lugar da Salvaguarda contra a Morte.
- **Tela:** a parte aparece como "Estabilizar" ou "Reviver", com os PV, o prazo e a penalidade.

## Alternativas descartadas

- **A penalidade como `flat_bonus` em cada alvo:** não existe um alvo para todos os testes de atributo, e o descanso teria de baixar vários números.
- **Contar o prazo da morte:** o Host não guarda quando o personagem morreu; a mesa confere pela nota.
- **Rolar a Salvaguarda contra a Morte antes da Aura of Life:** a aura cura no início do turno, antes do resto.

## Limites conhecidos

- **A morte instantânea sem dano** (o Death Ward) e o custo da Resurrection depois de 365 dias ficam com o mestre (partes no backlog).
- **Os PV máximos** que não diminuem na Aura of Life ficam com o mestre.
- **A aura vale em quem recebeu o efeito** ao conjurar; quem entra ou sai dela depois fica com a mesa.
- **Num monstro revivido**, a penalidade nos Testes d20 fica com o mestre (nota).
- **Partes do corpo, morte por velhice e "não era Morto-vivo"** ficam como texto da magia.

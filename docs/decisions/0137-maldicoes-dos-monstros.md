# 0137 — Maldições dos monstros

## Contexto

O 23c (nota 0133) deixou para depois as maldições que vêm das ações dos monstros. O 23f foi dividido (nota 0136), e elas entram no 23f2. O que cada bloco diz:
- **Mummy, Rotting Fist:** no acerto, amaldiçoado. Não recupera PV; os PV máximos não voltam no descanso longo e caem 3d6 a cada 24 horas.
- **Mummy Lord, Rotting Fist:** o mesmo, e sem os benefícios do descanso longo.
- **Rakshasa, Cursed Touch:** no acerto, sem os benefícios dos descansos curto e longo.
- **Incubus, Restless Touch:** no acerto, por 24 horas ou até o íncubo morrer, sem os benefícios do descanso curto.
- **Aboleth, Mucus Cloud:** só debaixo d'água. CON CD 14 no fim do turno dele, a até 5 ft; na falha, amaldiçoado: respira ar e água, não recupera PV fora d'água, e fora dela sofre 1d12 de ácido a cada 10 minutos sem molhar a pele.
- **Lamia, Corrupting Touch:** Enfeitiçado e Envenenado por 1 hora. Já entram como condições na falha (nota 0065).

Nenhuma diz como acaba. A regra das maldições (a possessão, nota 0133) vale: o Remove Curse e o Greater Restoration.

A escolha do usuário (05/12/2026): as maldições como estado no personagem, como os contágios.

O 23f2 foi dividido de novo, ao começar: o Counterspell, o Hellfire Spellcasting e o Reflective Carapace ficam no 23f3.

## Decisão

- **Dados:** o `import_afflictions.py` ganha as 5 maldições em `afflictions.json`:
  - o texto é o da ação no `monsters.json`;
  - a mecânica é curada, com cada citação conferida;
  - `source` diz o monstro e a ação.

  O Mucus Cloud ganha `underwaterOnly` na aura (`import_monsters.py`, efeito `aura` em `docs/effects-spec.md`). A entrada `mucus_cloud#curse` sai do backlog.
- **Motor:**
  - `AfflictionSchema` ganha `source`, `noHealing` (`always` ou `unless_underwater`), `noRest`, `maxHpLoss`, `endsAtDawn`, `endsWithSource` e `notes`;
  - `infection` fica opcional: a maldição do acerto pega direto;
  - o estado ganha `from` (o token do monstro) e `maxHpLost`;
  - `healingBlocked` diz qual maldição impede a cura;
  - `afflictionRestRules` ganha `noBenefit`, a maldição que tira os benefícios de cada descanso.
- **Host (protocolo 94, sem migração: os campos novos são opcionais no JSON das condições):**
  - **No acerto** do monstro com a ação da maldição (`attack.make`), e **na falha** da aura dele, o personagem é amaldiçoado. O monstro alvo ganha só a nota ao mestre;
  - **A cura** do personagem amaldiçoado não vale e vira uma entrada `affliction`. A cura do mestre pela tela (`hp.change`) passa por cima, como override;
  - **No fim do descanso**, quem tem a maldição daquele descanso não recebe nada (PV, Dados de Vida, espaços, recursos e Exaustão), com a nota;
  - **No "Amanhecer":**
    - a de 24 horas acaba;
    - a das múmias rola os PV máximos perdidos e guarda o total num ajuste "Maldição: PV máximos" (`flat_bonus` em `hp_max`). Ele sai no primeiro descanso longo sem a maldição;
  - **Depois de cada mudança**, a maldição com `endsWithSource` acaba quando o token do monstro morre ou sai da mesa;
  - **A aura com `underwaterOnly`** só vale com o dono marcado debaixo d'água (nota 0136).
- **Tela:** o painel de maldições do mestre (nota 0133) lista as 5 e aplica sem salvaguarda. A etiqueta nas condições mostra os PV máximos perdidos, "sem cura" e "sem descanso".

## Alternativas descartadas

- **Só a nota ao mestre:** a cura, os descansos e os PV máximos ficariam de cabeça, justamente o que faz a maldição pesar.
- **Um campo de PV máximos perdidos no personagem:** o ajuste do mestre já entra na ficha, aparece na lista e pode ser tirado à mão.

## Limites conhecidos

- **"Vira pó a 0 PV"** das múmias fica como nota na entrada.
- **O ácido do Aboleth fora d'água** (a cada 10 minutos) e respirar água ficam com o mestre.
- **As 24 horas** (o Incubus e a queda dos PV máximos) contam pelo "Amanhecer", como nos contágios.
- **A Lamia** continua só com as condições; a 1 hora fica com o mestre.
- **A forma de outro monstro** (Polymorph, nota 0124) não amaldiçoa: a ação é a do bloco da forma.

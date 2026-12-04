# 0125 — Trocas de forma dos monstros

## Contexto

O 21c3 fecha as formas (notas 0121 e 0124). Faltavam as trocas de forma dos próprios monstros:
- o Shape-Shift de 13 blocos (Doppelganger, Imp, Mimic, Night Hag, Oni, Quasit, Succubus, Vampire e os cinco licantropos);
- o Misty Escape do vampiro;
- o Incubus Form e o Succubus Form.

Diferente do Polymorph, o Shape-Shift não troca o bloco. Ele muda o tamanho, às vezes os deslocamentos, e quais ações valem: a mordida do lobisomem só na forma de lobo ou híbrida; na névoa, o vampiro não age e tem Resistência a todo dano.

Escolhas do usuário (04/12/2026), todas as recomendadas:
- **o Host confere as ações de cada forma,** e a tela só mostra as que valem;
- **o Misty Escape é automático** a 0 PV, com o mestre marcando morto à mão (sol, água corrente);
- **o Incubus Form e o Succubus Form são um botão do mestre** pela camada de forma; o Host não confere o Descanso Longo.

## Decisão

- **Dados (curados em `import_monsters.py` com o texto do SRD):**
  - `shapeShift` na ação de texto: a forma verdadeira e as formas, com o tamanho, os deslocamentos (substituídos), os efeitos (a névoa: Resistência aos 13 tipos) e `noActions` (na forma, só a própria troca);
  - `onlyIn`: as ações "(X or Y Form Only)" saem do nome, por id de forma; o importador confere que toda forma citada existe;
  - `atZeroHp`: a forma a 0 PV (a névoa), conferida com o texto do Misty Escape;
  - `becomes` nos traços Incubus Form e Succubus Form: o outro bloco.
- **Motor:** `shiftedVariant(creature, formId)` aplica a forma (ou a verdadeira) sobre o bloco; fica no subcaminho novo `rules-engine/forms`, para a tela filtrar as ações sem o compêndio.
- **No Host:**
  - **`tokenBlock`** soma o `shift` do token ao bloco: na forma verdadeira, também saem as ações das outras formas. Numa forma de magia (Polymorph), o Shape-Shift some com o resto do bloco.
  - **`monster.shift`:** quem controla o token ou o mestre; guarda `shift` (a forma e o tamanho de antes) e muda o tamanho do token. A 0 PV na névoa, recusa voltar.
  - **Misty Escape,** na passada depois de cada mudança: o monstro que acabou de ser marcado morto a 0 PV, com `atZeroHp` e fora dessa forma, toma a forma e deixa de estar morto. Marcar morto de novo, já na névoa, vale.
  - **A troca de bloco:** `form.start` num token de monstro com o `featureId` do traço; só o mestre, sem outra forma nem Shape-Shift ativo. A forma tem `swap` (o bloco inteiro troca, com os PV do token) e `locked`; `form.end` volta e desfaz o `shift` do outro bloco. A morte não desfaz a troca.
- **Tela:** no painel do mestre, os botões do Shape-Shift (as formas e a verdadeira) e da troca de bloco; o bloco, o Multiattack e as ações do token mostram só o que vale na forma.
- **Banco:** a coluna `shift` nos tokens (migração nova). **Protocolo:** `PROTOCOL_VERSION = 83`.

## Alternativas descartadas

- **Um bloco do compêndio para cada forma:** o SRD não traz esses blocos, e as estatísticas são as mesmas.
- **Só mostrar as ações de cada forma, sem conferir:** foge do "o Host é a autoridade" e deixa o lobisomem humano morder.
- **O Misty Escape por um botão na entrada do dano:** um passo a mais em toda queda do vampiro, que quase sempre foge.

## Limites conhecidos

- **A economia de ações** (Ação ou Ação Bônus para trocar) fica com a mesa, como nas outras ações de monstro.
- **O sol e a água corrente** (o vampiro não troca de forma, o Misty Escape falha) ficam com o mestre.
- **A Resistência da névoa** também vale contra o dano do sol; o mestre ajusta.
- **O lugar de descanso do vampiro** (as 2 horas, a volta Paralisado) fica com o mestre.
- **"Não pode falar"** no morcego e na névoa e **o equipamento** que não se transforma ficam com a mesa.
- **O Multiattack do lobisomem** numa forma sem uma das ações (o Longbow do lobo) é recusado inteiro; o mestre faz os ataques um a um.
- **As reações** do bloco no chat ainda aparecem em qualquer forma; o Host recusa as que não valem.

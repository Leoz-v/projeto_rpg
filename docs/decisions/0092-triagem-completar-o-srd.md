# 0092 — Triagem da Fase 10 (Completar o SRD)

## Contexto

Com a Fase 9 fechada (nota 0091), a etapa "Completar o SRD" (pedido de 28/11/2026, antes do editor de conteúdo da nota 0084) virou a Fase 10. O que sobrava no backlog de automação estava numa categoria só, `phase_4` (354 entradas), herdada da etapa de automação (nota 0015): monstros, itens e características misturados, alguns já resolvidos, outros que o Host nunca vai resolver.

O usuário escolheu começar pelos monstros e pediu uma triagem antes do código.

## Decisão

- **A `phase_4` sai; cada frente vira uma categoria do backlog:** `monsters` (51), `features` (80), `items` (47), `areas` (36, dependem das áreas de efeito no mapa) e `summons` (21, criaturas a partir de blocos e o Wild Shape). A triagem fica em `srd-source/tools/srd_triage.py`, com o motivo de cada grupo; o script do backlog acusa uma entrada sem frente, uma frente com entrada que não está mais na fila e uma entrada repetida.
- **Já resolvidas (21 → `structural`):** o Multiattack (nota 0066), a Resistência Lendária (nota 0069) e as 19 ações que encadeiam outra pelo campo `multiattack` (Pounce, Tail Swipe, Fiery Rays), detectadas sozinhas pelo script. Estavam na fila porque o backlog contava toda ação de texto.
- **Com o mestre (98 → `gm`):** movimento e posição (Charge, Flyby, Nimble Escape, Cunning Action, Teleport, botas e tapetes de voo), porque o Host não controla o deslocamento dos tokens; e o narrativo (Crystal Ball fica, por conjurar Scrying, mas Wand of Secrets, Feather Token, Sunlight Sensitivity dos vampiros e Divine Intervention saem).
- **Ordem da Fase 10:** monstros, áreas de efeito, características, itens, invocações e formas, o que ficou fora da importação (montarias, veículos, venenos, armadilhas, encontros) e os conversores de texto em TypeScript. As áreas vêm em segundo porque destravam sopros, auras, Sculpt Spells e vários itens.
- A frente de monstros se divide pelos grupos da triagem: regras do d20, reações ao dano, turno, reações do monstro, ações que conjuram magias e efeitos diretos. O plano dos PRs dela vem antes do código.

## Alternativas descartadas

- **Manter `phase_4` e marcar a frente num campo à parte:** a categoria já é o que o teste de guarda confere; um campo a mais repetiria a mesma informação.
- **Automatizar o movimento (Charge, Flyby):** o Host não acompanha o caminho dos tokens nem os Ataques de Oportunidade. Isso seria uma fase própria, não parte de completar o SRD.

## Consequências

- O total do backlog não muda (694); muda a distribuição. O teste de guarda aceita as categorias novas.
- Conteúdo novo sem efeito precisa entrar numa frente (ou em `gm`) no `srd_triage.py`, senão o script acusa.

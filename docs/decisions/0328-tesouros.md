# 0328 — Tesouros sorteados

## Contexto

É a última parte das sugestões que começaram na nota 0324. As tabelas já davam itens e moedas, mas só como texto no chat, e o SRD 5.2.1 não tem tabelas de tesouro.

## Decisão

- **O item sai pronto do sorteio.** O motor (`completeItem`) escolhe o que a tabela deixou em aberto: a versão, o item base ("Weapon, +1" vira uma espada longa) e a magia do pergaminho. O que não se guarda, como um serviço ou um navio, continua como texto.
- **Guardar tesouro:** a rolagem com itens ou moedas ganha um botão no chat do mestre. Na janela, ele muda moedas e quantidades, tira, soma itens ou sorteia de novo, e escolhe quem recebe.
- **`treasure.give`** leva tudo de uma vez ao saque de um encontro salvo ou ao inventário de um personagem, com as mesmas travas das transferências. Itens com cargas entram em cópias separadas.
- **Sem tabela, `treasure.generate`** sorteia pelo nível médio do grupo, em três tamanhos: bolsos, pequeno e de covil. As quantias e as chances de raridade são nossas, em `treasure.ts`, por faixa de nível (1–4, 5–10, 11–16, 17–20). Metade das vezes o item é consumível. Artefatos nunca saem.
- **Só o mestre recebe** a entrada `treasure_generated` e os itens da rolagem (`tableOutcome`).
- **A busca de itens** do saque virou um componente (`ItemPicker`), usado nas duas telas.

## Alternativas descartadas

- **Entregar direto ao grupo, dividindo as moedas:** a Ficha de encontro já divide o saque.
- **Perguntar ao mestre cada escolha em aberto:** um sorteio pararia para pedir cinco decisões. Ele troca o que não gostar.
- **Usar as quantias dos livros:** não estão no SRD.

## Consequências

`PROTOCOL_VERSION` sobe para 279, sem migração do banco. As quantias são um ponto de partida: vale ajustá-las depois de jogar. As rolagens antigas de tabelas continuam sem o botão.

# 0239 — Editor de magias e referências com nomes

## Contexto

Magias vêm depois das subclasses na ferramenta de criação (nota 0231). O formulário gerado do schema já cobre a magia inteira: círculo, escola, componentes, partes da resolução, área, invocação e forma. Mas vários campos citam outras entradas pelo identificador: as classes da lista da magia, as criaturas invocadas, as magias e os talentos concedidos por espécies, antecedentes, talentos e classes, e as listas de magias das escolhas. Para uma entrada homebrew, o identificador é um código como `homebrew_3f9c…`. A nota 0238 resolveu só o `classId` da subclasse, com uma troca por tipo (`withRefs`).

## Decisão

- **Magias entram no registro `content-kinds.ts`.** A ficha do Tidy, só para leitura, mostra círculo, escola, tempo de conjuração, alcance, duração, componentes, material, concentração e ritual.
- **Referências com nomes em todos os tipos e em qualquer profundidade** (`references.ts`, no lugar de `withRefs`). O formulário troca pelo nome do campo:
  - `classId`, `lists` e `classes` viram listas de classes;
  - `spellId` e `spellIds`, de magias;
  - `featId`, de talentos;
  - `monsterId`, de criaturas.

  Cada lista reúne o SRD e a campanha, com os rascunhos marcados. Enquanto as listas do SRD carregam, o campo continua de texto.
- **Listas de identificadores:** até 24 opções, aparecem como caixas de seleção (as classes de uma magia). Acima disso, aparecem como os itens escolhidos, cada um com "Remover", e um seletor para adicionar (magias concedidas).
- **O que não existe mais aparece como "(não encontrado)"**, no seletor e nas listas. O seletor não mostra outra opção no lugar.
- **O Host confere as magias** ao publicar e ao editar uma publicada: as classes da lista existem (SRD ou publicadas) e as criaturas das opções de invocação também. Uma magia publicada entra na lista das classes que ela cita e aparece nas escolhas de magia dos personagens.
- Rótulos em pt-BR para as escolas, as partes da resolução e as formas de área.

## Alternativas descartadas

- **Uma troca por tipo** (`withRefs` da nota 0238): cada tipo repetiria as mesmas referências, e as concessões aninhadas ficariam de fora.
- **Uma caixa de seleção para cada magia do SRD:** são 339. O seletor para adicionar mantém a lista curta.
- **"Colar texto" (`convertSpell`) já neste PR:** o usuário pausou os conversores (14/12/2026) para priorizar a criação manual; o atalho pode voltar depois.

## Consequências

- Os próximos tipos (criaturas, armadilhas, perigos e maldições) recebem as referências sem código novo, quando usarem os mesmos nomes de campo.
- Sem mudança de protocolo nem de banco.

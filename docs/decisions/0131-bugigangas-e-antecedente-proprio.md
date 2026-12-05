# 0131 — Bugigangas e antecedente próprio

## Contexto

O item 7 da Fase 10 traz o resto do SRD que nunca foi importado. O usuário aprovou a divisão em sete PRs em 04/12/2026. O 23a cobre duas partes da criação de personagem:
- a tabela Trinkets (pp. 26–27): ao criar o personagem, rola-se uma vez 1d100 e ganha-se uma bugiganga. O mestre também usa a tabela;
- o Creating a Background (pp. 192–193): o passo a passo de um antecedente próprio. São três atributos, um talento de Origem, duas perícias, uma ferramenta e 50 PO de equipamento.

## Decisão

- **Bugigangas como itens:**
  - o `import_gear.py` lê a tabela e gera 100 itens de equipamento (`trinket_01` a `trinket_100`; o 00 é o 100);
  - o nome começa com "Trinket:", para a busca achar, e o campo `trinket` do `GearSchema` guarda o número da linha;
  - o importador confere que as 100 linhas vêm em ordem.
- **Rolagem no Host (protocolo 88):**
  - a intenção `trinket.roll` rola 1d100, põe o item no inventário e publica `trinket_rolled`;
  - o dono rola uma vez, se o personagem ainda não tem bugiganga; o mestre rola sempre, para repor ou encher bolsos;
  - na tela, o botão "Rolar bugiganga" fica no inventário.
- **Antecedente próprio:**
  - o passo de antecedente ganha `custom` (nome, três atributos, talento, duas perícias e ferramenta), com `backgroundId` `custom`;
  - o motor (`customBackground`) monta um antecedente como os do compêndio e confere que o talento é de Origem e que a ferramenta existe;
  - a ficha mostra o nome dele (`backgroundName`);
  - na criação, "Antecedente próprio…" abre o formulário.
- **O equipamento de 50 PO entra pelo inventário,** como o dos antecedentes do compêndio: o pacote inicial ainda não é modelado.

## Alternativas descartadas

- **O antecedente próprio como conteúdo da campanha:** ele é de um personagem, e o editor de conteúdo (nota 0084) vem depois da Fase 10. No passo, ele viaja com o personagem e é conferido pelo motor como os outros.
- **Um item "Trinket" com o texto escolhido à parte:** o inventário guarda só ids do compêndio; um item por linha cabe sem mudar o inventário.
- **Limitar a rolagem do dono por um campo no personagem:** basta olhar se ele já tem uma bugiganga, sem estado novo nem migração.

## Consequências

- Sem migração de banco: `custom` é opcional no passo, que já é JSON validado.
- As 100 bugigangas aparecem na busca de itens; o mestre pode dar uma específica.

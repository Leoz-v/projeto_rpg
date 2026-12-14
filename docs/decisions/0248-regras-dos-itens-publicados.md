# 0248 — Editar as regras dos itens publicados

## Contexto

Desde a nota 0232, o mestre muda a mecânica de qualquer conteúdo publicado, e as fichas se recalculam. Os itens ficaram de fora: num item publicado só se revisava o texto ou se criava uma cópia com outro identificador (nota 0197). Diferente de uma espécie ou classe, um item tem cópias nos inventários com estado próprio: variante, item base, sintonização, equipado, cargas gastas, arma do pacto e a magia de um pergaminho. Uma mecânica nova pode deixar esse estado inválido.

## Decisão

- **`content.update` passa a valer para itens publicados.** O Host confere as referências, como nos outros tipos, e no mesmo patch ajusta todas as cópias da mesa: inventários de personagens (inclusive dentro de recipientes) e de NPCs, estoques dos grupos, cargas dos veículos e encontros salvos, com o equipamento e o saque dos modelos. Cada registro alterado sobe de revisão.
- **O ajuste é regra do motor** (`reconcileInventoryEntry`):
  - variante removida → a primeira da definição nova;
  - item base que não serve mais → o primeiro que serve;
  - sem exigência de sintonização → a cópia deixa de estar sintonizada;
  - cargas gastas acima do novo máximo → o máximo; sem cargas → somem;
  - outro tipo físico (outro item base) → desequipada;
  - deixou de ser arma → deixa de ser a arma do pacto;
  - deixou de ser pergaminho → a magia guardada some.
- **Recusado, com a sugestão de criar uma cópia:** mudar o tipo do item (arma, armadura, ferramenta, equipamento, item mágico), trocar escudo por armadura ou o contrário, e um pergaminho cuja magia guardada não cabe no círculo novo. Nesses casos, não há ajuste que preserve o que o jogador tem.
- **O mestre vê antes de salvar** o que muda em cada cópia, por dono. O processo main calcula com a mesma função do Host (`content:preview-item-edit`), sem alterar a mesa.
- **Na interface:** "Editar regras" nos itens publicados da seção "Itens homebrew" abre o formulário gerado do schema do motor dentro da ficha de item do Tidy, como nos outros tipos. Criar e publicar itens continua no fluxo das notas 0187 a 0209, e "Revisar texto" e "Copiar para rascunho" continuam valendo.
- **A importação de homebrew** (nota 0247) passa a oferecer "Substituir" também para itens publicados, com o mesmo ajuste.

## Alternativas descartadas

- **Recusar a mudança quando alguma cópia ficaria inválida:** o mestre teria de mexer nos inventários à mão antes, o que não é o papel dele.
- **Versionar o item (cópias antigas presas à revisão antiga):** dois itens com o mesmo identificador e regras diferentes na mesma mesa.
- **Deixar o tipo do item mudar e desequipar tudo:** uma arma que vira armadura mudaria recipientes, cargas, pacto e carga de NPC de formas difíceis de prever.

## Consequências

- Sem mudança de protocolo nem de banco: o formato das mensagens é o mesmo, e só o Host decide o ajuste.
- O texto de ajuda dos itens homebrew e a confirmação de publicar deixam de dizer que as regras ficam fixas.

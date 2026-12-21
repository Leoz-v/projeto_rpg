# 0267 — Só as mudanças vão do main para a tela

## Contexto

A rede já manda só o que mudou, mas o processo main mandava o estado inteiro da mesa à tela a cada ação (237 KB numa campanha de teste, contra menos de 1 KB da mudança). Além da cópia, todo objeto chegava novo: a tela refazia as consultas de PV e de visão até numa mensagem de chat.

## Decisão

- `src/shared/table-sync/` guarda as duas pontas. No main, `StateFeed` compara o estado novo com o último enviado e manda operações JSON Patch (`TableFeedEvent`). Na tela, `TableReplica` as aplica com o mesmo `applyPatch` da rede.
- A diferença é calculada na saída para a tela, sobre o estado que ela veria (já filtrado e com a janela do chat). Vale igual para o mestre e o jogador. Como o estado é imutável, o que é o mesmo objeto não é percorrido.
- Cada estado tem um número que só cresce, inclusive entre mesas, e a mudança diz de qual parte. Se a tela não tiver esse estado, descarta a mudança e pede a mesa inteira (`getTable`), uma vez por vez, até alcançar o último anunciado.
- Mais de 2.000 operações, outra campanha ou a primeira entrega: vai o estado inteiro.
- O `TableController` continua emitindo o estado completo; a conversão fica em `src/main/index.ts`.
- Na tela, uma consulta ao main declara tudo de que depende. Os perfis de visão, os PV máximos e as defesas dos NPCs passaram a incluir os mapas e o homebrew, que antes só atualizavam porque tudo chegava novo.

## Alternativas descartadas

- **Repassar as operações da rede ou do executor:** são outras para o mestre, para cada jogador e numa ressincronização, e não consideram a janela do chat.
- **Fazer a cópia no preload:** o `contextBridge` clona o que passa por ele, e os objetos chegariam novos do mesmo jeito.

## Consequências

- O contrato de rede não muda (`PROTOCOL_VERSION` igual).
- O que não mudou é o mesmo objeto na tela, e comparar referências passa a valer. Em troca, alterar o estado no lugar, que já era proibido, agora corromperia a cópia.
- Os testes do `TableController` passam todo evento por essas duas pontas e conferem que o estado chega igual, inclusive a ordem das chaves.

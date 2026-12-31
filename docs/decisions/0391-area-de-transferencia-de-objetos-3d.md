# 0391 — Área de transferência de objetos do editor 3D

## Contexto

Ao mobiliar uma sala, duplicar uma mesa e as cadeiras com Ctrl+D pode deslocar cada peça por uma distância diferente. O mestre precisa reposicionar o conjunto e corrigir o espaçamento.

## Decisão

Na ferramenta Objetos, Ctrl+C guarda as propriedades da seleção e as posições relativas ao objeto principal na memória do editor. Ctrl+V posiciona esse objeto no cursor com o encaixe atual e aplica o mesmo deslocamento ao grupo na camada ativa.

O editor confere os limites e as chaves do catálogo e carrega os modelos antes de inserir as cópias. Se a inserção falhar, remove as peças já inseridas. Cada colagem gera novos IDs e uma ação no histórico. Refazer recupera os IDs daquela ação.

## Alternativas descartadas

- Guardar referências aos objetos originais faria a cópia mudar ao editar ou excluir a seleção.
- Ajustar cada peça à borda do mapa alteraria o espaçamento. Recusar o grupo inteiro permite tentar de novo em outra posição.

## Consequências

O mestre pode repetir o conjunto em outra sala ou camada mesmo depois de apagar os originais. A cópia dura enquanto o editor estiver aberto. Ctrl+D continua disponível para duplicar ao lado.

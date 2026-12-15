# 0251. Patches por entrada do diário de personagem

## Contexto

Criar, editar ou excluir uma anotação substituía todo o array do diário no patch da sessão. Para terceiros, o Host também reenviava a lista pública inteira quando ela mudava, mesmo que só uma entrada tivesse sido alterada.

## Decisão

O Host emite operações JSON Patch de inserção, substituição ou remoção no índice da entrada. A autorização do dono/mestre, o limite de entradas, a ordenação e a revisão por entrada permanecem. Estados legados sem o campo são inicializados com um patch da lista.

Para terceiros, o Host compara somente as listas autorizadas antes e depois da mudança e calcula os índices da visão pública. Uma anotação que se torna compartilhada é inserida; uma que se torna privada é removida. Alterações exclusivamente privadas não expõem conteúdo nem índices privados. Sem estado anterior, o Host conserva o fallback da lista pública completa.

## Alternativas

Manter a substituição integral desperdiça banda e serialização. Enviar o índice bruto do Host a terceiros é incorreto, pois as anotações privadas não aparecem na lista deles. Trocar a lista por um mapa de UUIDs exigiria alterar o estado, os consumidores e a persistência sem necessidade.

## Consequências

As operações existentes do protocolo já aceitam caminhos de arrays; não há mudança incompatível nem incremento de versão. O armazenamento SQLite continua por linha de personagem, sem migração. Os testes de regressão comparam os estados reconstruídos a partir dos patches com os snapshots autorizados.

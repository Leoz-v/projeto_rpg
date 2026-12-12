# 0222 — Cache compartilhado de geometria de cenas 3D

## Contexto

O movimento de tokens relia o JSON da cena e extraía o terreno a cada intenção, inclusive durante a caminhada contínua. Névoa e visibilidade já mantinham um cache separado para terreno e luzes.

## Decisão

Extrair a geometria estática (heightfield de superfície/interior, aberturas e luzes embutidas) em um cache por sessão, indexado pelo SHA-256 imutável do asset. Movimento, névoa e visibilidade consultam a mesma entrada. A criação ou atualização de mapas aproveita o documento já lido para preencher o cache; cenas de campanhas carregadas são resolvidas sob demanda. Assets ausentes podem ser consultados novamente; JSON inválido não é reprocessado a cada movimento.

Paredes e portas continuam no estado autoritativo do mapa, incluindo alterações manuais e estado aberto/fechado. A extração das paredes embutidas permanece na criação/atualização da cena, com os metadados atuais do catálogo e novos IDs. Não congelar esses dados em um cache exclusivamente por hash, pois o catálogo pode mudar independentemente do JSON.

## Alternativas descartadas

- Manter dois caches: duplica a extração e a memória.
- Guardar todo o JSON ou cachear paredes editáveis: retém dados desnecessários ou arrisca desatualizar a colisão.

## Consequências

O caminho de movimento não lê nem analisa o asset novamente após a primeira resolução bem-sucedida. O primeiro acesso ainda é síncrono; a entrada permanece até o fim da sessão. Um novo hash carrega outra geometria sem alterar os dados de mapas que ainda usam o hash anterior. Não há mudanças de protocolo, persistência ou regras de movimento.

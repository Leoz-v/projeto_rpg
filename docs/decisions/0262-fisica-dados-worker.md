# 0262 - Física visual de dados em Web Worker

## Contexto

A bandeja 3D compartilhava a thread de UI com a simulação física. Lançamentos maiores podiam competir com o mapa e a ficha. A apresentação nunca pode mudar os resultados resolvidos pelo Host.

## Decisão

Executar o núcleo Cannon-es existente em Web Worker dedicado por lançamento, com mensagens TypeScript locais e no máximo um pedido de quadro pendente. O worker recebe apenas as faces já filtradas e opções cosméticas; a UI recebe poses e colisões. O worker termina ao completar, cancelar ou expirar a apresentação. O prazo independente de 4,5 segundos libera o chat mesmo se o worker não responder. Não há mudança de IPC, protocol version, CSP ou motor de regras.

## Alternativas

Manter os cálculos na thread de UI ou transferi-los ao processo main aumentaria a contenção da interface ou da autoridade da mesa. Não há necessidade de uma thread Node ou serviço remoto.

## Consequências

O mapa PixiJS e a autoridade do Host continuam inalterados. Falha, invisibilidade, redução de movimento ou fechamento da mesa descartam a apresentação local sem bloquear resultados. O worker não executa regras de D&D. A distribuição deve incluir o bundle local do worker.

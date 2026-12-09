# 0154 — Testes de atributo nativos

## Contexto

A ficha Tidy recorria a uma fórmula de dado para testes de atributo sem perícia, perdendo as regras e os modificadores da ficha. O motor já deriva `checks` e resolve esses testes na leitura de pergaminhos.

## Decisão

Estender `SheetRollTarget` com `{ kind: 'ability', ability }`. O mesmo caminho de `roll.d20` usa `sheet.checks`, regras de d20 e RNG do Host. O chat identifica o atributo; inspiração e reações aplicáveis a testes continuam funcionando. A ficha nativa oferece a ação.

## Alternativas descartadas

Não enviar modificador calculado no renderer nem usar uma fórmula genérica. Não criar outro Intent para um alvo da mesma família de rolagens.

## Consequências

Protocolo 106: todos os participantes precisam atualizar o app. Não muda o esquema do banco. O Tidy ainda precisa ser recompilado com a chamada nativa para consumir a nova opção. A numeração deve ser conferida de novo ao sincronizar com a main.

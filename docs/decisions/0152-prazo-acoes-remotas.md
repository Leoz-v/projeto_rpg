# 0152 — Prazo de resposta das ações remotas

## Contexto

Um Host conectado podia deixar um `Intent` sem resposta final indefinidamente. O cliente ignorava `pending_gm` e mantinha a promessa e seu registro até a desconexão.

## Decisão

Cada ação tem um prazo configurável de 30 s pela primeira resposta. O primeiro `pending_gm` substitui esse prazo por outro configurável, de 5 min, sem renovação em confirmações intermediárias repetidas. Resposta final, erro correlacionado, falha síncrona de envio, expiração e desconexão encerram a espera e liberam seu temporizador. A expiração usa o resultado local `rejected` com código `internal_error` e mensagem de resultado desconhecido, sem mudar o contrato de rede.

## Alternativas descartadas

- Um único prazo para todas as ações: curto demais para a intervenção humana ou longo demais para falhas comuns.
- Reenviar ou cancelar automaticamente: o Host pode já ter aplicado a ação; repetir pode duplicá-la e cancelar exigiria um novo contrato.

## Consequências

O jogador deixa de esperar indefinidamente, mas uma ação pode ser aplicada depois da expiração. Patches continuam sendo processados e respostas tardias são ignoradas pelo registro de ações. Os prazos são locais ao cliente, configuráveis via `ConnectOptions`, sem mudança da versão do protocolo ou do banco. O executor atual devolve resultados finais diretamente; a aprovação intermediária é tratada defensivamente no transporte.

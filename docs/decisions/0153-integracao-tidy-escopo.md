# 0153 — Escopo de preferências e respostas de Intent na integração Tidy

> O empacotamento descrito nesta nota foi substituído pelo workspace local na [nota 0214](0214-tidy-no-workspace.md).

## Contexto

As fichas Tidy mantêm preferências locais. Monstros e configurações precisam receber o identificador da campanha e do jogador; o adaptador anterior também confundia uma aprovação pendente com uma ação concluída.

## Decisão

Passar `view.state.campaign.id` e `view.info.playerId` às fichas de NPC e ao diálogo de configurações. Consultar o papel a partir do estado atual da mesa, sem promover permissões de uma ficha anterior. Preservar `applied`, `rejected` e `pending_gm` na ponte, deixando o Host como autoridade. Atualizar o lockfile para o commit de distribuição já presente no fork Tidy (`b9d3d83`), que expõe o escopo e os resultados de Intent.

## Alternativas descartadas

Não usar o nome da campanha como identificador (pode se repetir); não gravar preferências como estado autoritativo; não transformar uma solicitação pendente em sucesso. Não copiar o código-fonte do Tidy para o renderer.

## Consequências

Sem alterações no protocolo ou banco. Dados antigos sem escopo não são migrados automaticamente. Alterações de código do Tidy posteriores à distribuição ainda exigem uma nova compilação do pacote e atualização via `pnpm run update:tidy`. Validar fichas simultâneas, troca de campanha e fluxos de aprovação em mesa.

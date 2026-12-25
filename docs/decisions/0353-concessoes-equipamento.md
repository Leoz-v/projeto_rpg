# 0353 — Concessões físicas de equipamento na progressão

## Contexto

Tidy Quadrone exibe as concessões e escolhas de itens na progressão. O motor nativo já resolve fontes, níveis e opções com pré-requisitos, mas não concede equipamento físico a partir dessas declarações. O inventário é independente da construção.

## Decisão

Concessão `equipment` com identidade estável, nome, até vinte referências nativas de item (quantidade, variante, base e pergaminho quando necessários) e moedas opcionais. A publicação valida referências reais. A resolução da construção inclui os lotes atingidos e apenas os caminhos de escolha aplicados, inclusive níveis posteriores de uma opção. O editor React configura os campos e a ficha mostra as ofertas. O mestre confirma uma entrega a uma ficha completa; o Host compara o lote e escolhas observados, recusa fora das condições, valida capacidade e referências, entrega cópias reais com IDs novos e grava o histórico no mesmo patch. Itens com cargas ou usos independentes entram como cópias individuais. Moedas preservam os saldos existentes. Uma identidade de fonte e concessão só pode ser entregue uma vez; o histórico também impede trocar uma escolha que já gerou um lote por alternativa incompatível. Não se retira ou recria equipamento ao editar a construção: pode já estar transferido ou consumido. Histórico de entregas permanece com o personagem.

## Limites

Não se autocredita a cada recálculo nem se entrega equipamento a partir de rascunho editável por jogador. O mestre entrega explicitamente. Talentos repetíveis não multiplicam o mesmo ID de concessão; declare identidades distintas para concessões distintas. Não se inventa equipamento inicial de fontes SRD que não declaram os lotes. Não há migração de documentos ou UUIDs arbitrários do Foundry. O saldo de moedas e o inventário são os subsistemas existentes.

## Consequências

Protocolo 294. O histórico opcional entra no JSON de construção do personagem; nenhum campo de banco novo.

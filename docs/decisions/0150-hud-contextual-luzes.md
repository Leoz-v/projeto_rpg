# 0150 — HUD contextual de luzes

## Contexto

O mestre gerencia fontes pelo painel global; no 2D, o marcador só alterna a luz.

## Decisão

Clique direito curto no marcador da fonte de luz da superfície abre uma HUD no estilo de token, somente para o mestre, no 2D e 3D. Luzes dinâmicas permitem alternar, editar cor (seletor livre e a mesma paleta da criação, via light.update), raios e chama, ou remover. Os marcadores 3D acesos refletem a cor atual da fonte. Fontes embutidas também permitem editar cor, raios e chama, apagar, acender, remover e restaurar. O painel global permanece disponível; no 2D, clique esquerdo continua alternando a luz. Arrastar com o botão direito continua reservado à câmera.

## Alternativas e consequências

A HUD envia intenções ao Host. Fontes dinâmicas usam light.update; fontes embutidas usam map_prop_light.update (protocolo 105), com ajustes separados do estado ligado/desligado. Os ajustes são persistidos na nova coluna prop_light_settings, sem modificar o documento 3D imutável, e são descartados ao substituir o documento. Marcadores projetados no 3D permanecem visíveis para o mestre mesmo quando apagados. Fontes subterrâneas não recebem marcadores nesta mudança.

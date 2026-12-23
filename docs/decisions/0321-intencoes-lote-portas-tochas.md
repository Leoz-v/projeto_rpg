# 0321 — Intenções em lote para portas e tochas do mapa

## Contexto

Na HUD do mapa (`WallHudControls.tsx` e `LightingHudControls.tsx`), os botões do mestre para "Abrir/Fechar portas" e "Apagar/Acender todas" as tochas do mapa disparavam um loop de intenções individuais (`wall.update` e `map_prop_light.set`), gerando dezenas de transações, gravações no SQLite, recálculos de visão/exploração e broadcasts WebSocket separados para uma única ação do usuário.

## Decisão

Adicionar duas intenções exclusivas do mestre na versão `272` do protocolo (`docs/network-protocol.md`):

- `door.set_all`: `{ mapId, open }` — abre ou fecha todas as portas (`door` e `secret_door`) do mapa numa única transação atômica, recalculando a exploração uma só vez.
- `map_prop_light.set_all`: `{ mapId, propLightIds, state: "on" | "off" }` — liga ou apaga o conjunto informado de fontes de luz embutidas do `scene3d` num único patch sobre `propLightOverrides`, preservando fontes marcadas como `"removed"` ao apagar todas e recalculando a exploração uma só vez ao acender.

## Alternativas descartadas

- **Reutilizar `wall.replace` para portas:** exige reenviar todos os segmentos de parede do mapa e recria IDs de paredes, quebrando referências estáveis.
- **Manter múltiplas intenções no cliente:** continua causando rajadas de patches, recálculos redundantes de visão no Host e múltiplas gravações no banco.

## Consequências

- `PROTOCOL_VERSION` sobe de `271` para `272`.
- Ações em lote na HUD passam a gerar exatamente uma intenção, um recálculo de exploração e um único `StatePatch`.

# 0155 — Inspeção de itens do inventário no Tidy

## Contexto

A ficha de item do Tidy existe, mas o inventário do host não a abre. Itens do compêndio são definições compartilhadas, enquanto as quantidades, cargas e sintonia pertencem a instâncias.

## Decisão

Publicar metadados das entradas válidas junto de `CharacterSheetView`, indexados por `instanceId`. Adaptar os dados derivados para uma ficha Tidy de leitura, com identidade de personagem e instância; abrir pelo painel de inventário existente e fornecer um slot para a lista principal do próximo build do Tidy.

## Alternativas descartadas

Não editar definições do compêndio pela ficha de uma cópia; não duplicar regras de uso nem importar o compêndio no renderer.

## Consequências

Sem novos intents ou campos persistidos. O inventário nativo continua responsável por ações, cargas e remoções. Metadados ausentes são exibidos como indisponíveis; nenhuma regra é inventada. O slot principal exige reconstruir o pacote Tidy.

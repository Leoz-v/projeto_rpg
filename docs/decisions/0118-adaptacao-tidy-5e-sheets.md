# 0118 — Adoção direta do fork Tidy 5e Sheets (Quadrone)

> O empacotamento descrito nesta nota foi substituído pelo workspace local na [nota 0214](0214-tidy-no-workspace.md).

Substitui a decisão `0108-redesenho-da-ficha.md`.

## Contexto

Em 02/12/2026, foi decidido que o `projeto_rpg` não recriará uma ficha inspirada no Tidy 5e do zero: o fork dedicado [`MOTHblank/tidy-5e-sheets`](https://github.com/MOTHblank/tidy-5e-sheets) **é** o sistema de fichas do `projeto_rpg`, preservando o visual/CSS Quadrone e substituindo a API do Foundry VTT pela API do `projeto_rpg` (`ProjetoRpgTidyApi`, `FoundryBridgeAdapter`, `window.vtt`, `Intent`).

## Decisão

- **Consumo direto do fork como pacote (`tidy5e-sheet`):** em vez de duplicar código ou CSS do Tidy dentro de `src/renderer/`, o `projeto_rpg` consome diretamente o pacote `tidy5e-sheet` (build ESM + CSS + `.d.ts` + assets CSP-safe em `dist-projeto-rpg/`).
- **Ponte fina no renderer (`TidySheetHost.tsx`):** `src/renderer/src/components/TidySheetHost.tsx` importa `TidyCharacterSheet`, `TidyNpcSheet` e `tidy5e-sheet/styles.css` do pacote `tidy5e-sheet`, injetando apenas os subpainéis nativos do `projeto_rpg` (via `TidyHostSlots`) e o `useRoller`.
- **Todas as fichas Quadrone disponíveis no fork:** Character, NPC, Item (13 subtipos), Container, Group, Encounter, Vehicle, Faction e ActorLimited, prontas para serem ativadas na mesa conforme os esquemas do protocolo evoluírem.
- **CSP do Electron e ícones:** o build do fork resolve todas as URLs de imagens/fontes do Quadrone e externaliza fontes/imagens em arquivos estáticos (`./assets/*`) sem `data:font/`, compatível com `default-src 'self'`, usando `@fortawesome/fontawesome-free` com fallbacks para ícones Pro.
- **Licença:** atribuição MIT do Tidy 5e Sheets mantida em `NOTICE`.

## Consequências

- `TableScreen.tsx` abre `TidyCharacterSheetHost` para personagens e `TidyNpcSheetHost` para tokens de monstros.
- Nenhuma cópia duplicada de componentes ou CSS do Tidy permanece em `src/renderer/src/components/tidy-sheet/` ou `src/renderer/src/styles/tidy5e-bridge.css`.
- Evoluções nas fichas (novas abas, ajustes de layout Quadrone, suporte a Group/Encounter/Vehicle/Item) acontecem diretamente no repositório `tidy-5e-sheets`.

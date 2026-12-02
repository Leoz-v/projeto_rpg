# 0110 — Adaptação direta do Tidy 5e Sheets (Quadrone) em React

Substitui a decisão `0108-redesenho-da-ficha.md`.

## Contexto

Em 02/12/2026, o usuário clonou o repositório `tidy-5e-sheets` dentro do projeto e pediu para adaptá-lo diretamente ao `projeto_rpg`, preservando 100% do visual e layout do Quadrone e substituindo 100% do funcionamento do Foundry VTT pela API existente do `projeto_rpg` (`window.vtt.characterSheet`, `sendIntent`, `DerivedSheet`), com `TODO`/`STUB` explícitos onde o protocolo ainda não cobre alguma funcionalidade.

## Decisão

- **Visual e layout 100% fiéis ao Tidy 5e Quadrone:** o CSS original do Tidy (`tidy-5e-sheets/src/css/`) e seus assets públicos (emblemas de CA/atributos/iniciativa/nível/inspiração, texturas, banners e fontes Roboto Condensed e Signika Negative) entram em `src/renderer/src/styles/tidy5e/`, acompanhados de uma camada isolada (`foundry-bridge.css`) que fornece os utilitários de layout do Foundry (`.flexrow`, `.flexcol`, `.window-header`, temas claro/escuro) dentro de `.tidy5e-sheet`.
- **Componentes em React + TypeScript estrito:** em vez de adicionar Svelte 5 ao bundle do renderer, a estrutura DOM e as classes CSS do Quadrone são portadas para React em `src/renderer/src/components/tidy-sheet/`, começando pela ficha de personagem (`TidyCharacterSheet`).
- **Ícones:** `@fortawesome/fontawesome-free` é instalado como dependência, com mapeamento em `foundry-bridge.css` para ícones Pro usados no Tidy.
- **API 100% `projeto_rpg`:** todas as leituras vêm da ficha derivada (`DerivedSheet`) e todas as mutações/rolagens disparam `Intent`s ao Host via `sendIntent` e `useRoller`. Funcionalidades ainda inexistentes no protocolo (Temp Max HP, Inspiração Heroica simples, Biografia/Personalidade no servidor, favoritos persistidos no servidor, peso/carga) ficam marcadas com `TODO`/`STUB`.
- **Licença:** atribuição MIT do Tidy 5e Sheets adicionada em `NOTICE`.

## Consequências

- `TableScreen.tsx` passa a abrir `TidyCharacterSheet`.
- Próximos passos naturais (em tarefas futuras): adaptar as fichas de NPC/Monstro e de Itens usando o mesmo CSS Quadrone já instalado.

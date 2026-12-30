# 0384 — Regras homebrew da campanha em Opções

## Contexto

Mesas de D&D frequentemente adotam regras da casa conhecidas (críticos brutais, Exaustão anti-ioiô ao cair a 0 PV, simplificação de componentes materiais, poções de cura como ação bônus ou ação completa com cura máxima e variações de flanqueamento). Sem configuração centralizada e autoritativa no Host, essas escolhas exigiam ajustes manuais a cada rolagem.

## Decisão

1. **Schema e lógica pura no motor (`packages/rules-engine`):**
   - `HomebrewRulesSchema` e `DEFAULT_HOMEBREW_RULES` em `schemas/homebrew-rules.ts` (padrões reproduzem exatamente o SRD 5.2.1).
   - Resolução declarativa em `engine/homebrew-rules.ts`:
     - **Acertos críticos (`criticalHit`, `criticalHitAppliesToMonsters`):** `srd`, `max_plus_roll` (dados máximos fixos + rolagem normal, preservando termos separados para a bandeja 3D), `double_rolled_dice`, `double_total` e `max_all`.
     - **Queda a 0 PV (`zeroHpExhaustion`, `zeroHpExhaustionAppliesToNpcs`):** `off`, `always` ou `combat_only`, aplicando +1 Exaustão ao cair de PV positivos para 0 (respeitando imunidade, Death Ward, morte por Exaustão 6 e revertendo via `PendingZeroHp.exhaustionAdded` se o personagem evitar cair a 0 PV com Relentless Endurance / Relentless Rage).
     - **Componentes materiais (`spellMaterials`):** `srd`, `priced_only` (somente com preço em PO), `priced_consumed_only` (somente com preço em PO e consumidos) ou `none`.
     - **Poções de cura (`healingPotions`):** `srd`, `bonus_roll_action_max` (ação bônus rola; ação completa cura o máximo) ou `always_max`. Identifica poções de cura via `healingPotionInfo` sem reconhecer itens pelo nome.
     - **Flanqueamento (`flanking`, `flankingRequiresOppositeSides`, `flankingAppliesToMonsters`, `flankingBlockedWhenFlanked`):** `off`, `advantage`, `bonus_2` ou `bonus_1`, com geometria exata de lados/cantos opostos no grid (para qualquer tamanho) ou aliado adjacente, além de opção anti-fila indiana.
2. **Protocolo e persistência (`PROTOCOL_VERSION = 307`, nova migração em `campaign-db.ts`):**
   - `SessionState.homebrewRules?` persistido em `campaign.homebrew_rules_json`, sincronizado para todos os jogadores da mesa (leitura para jogadores; alteração exclusiva do mestre via `homebrew_rules.configure`).
   - `item.use` e `npc.inventory` (`use.heal`) aceitam `potionAction?: 'bonus' | 'action'`.
3. **Interface em Opções:**
   - Nova seção **Campanha → Regras homebrew** em `AppOptions` abrindo `HomebrewRulesSettingsWindow` (baseado em `SettingsWindow`), com categorias **Combate** e **Magia e itens**, exemplos ao vivo, modo somente leitura para jogadores e restauração para os padrões do SRD para o mestre.

## Alternativas descartadas

- **Guardar regras homebrew como preferências locais do cliente:** violaria a autoridade do Host e causaria divergência entre jogadores.
- **Colocar tudo dentro da aba Homebrew do diálogo de temas da ficha (Tidy 5e):** mistura regras de combate/conjuração do VTT com configurações visuais da ficha e dificulta a descoberta direta em Opções.

## Consequências

- `PROTOCOL_VERSION` sobe para `307` e `CAMPAIGN_DB_SCHEMA_VERSION` sobe com a nova coluna `homebrew_rules_json`.
- Campanhas antigas migram automaticamente com valor `'null'` (padrões do SRD 5.2.1), sem alterar nenhum comportamento existente.

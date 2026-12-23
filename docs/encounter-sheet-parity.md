# Auditoria de paridade da ficha de encontro

Referência primária: Tidy 5e Quadrone, commit 18edc48e4a9d521dcb1123c5457391da7da21bdd. Referência de implementação: fichas React nativas do VTT (personagem, NPC e grupo). O objetivo é equivalência funcional no VTT, não reproduzir documentos e flags do Foundry.

| Referência Tidy | Implementação VTT | Observações |
|---|---|---|
| EncounterSheet.svelte, cabeçalho e recompensa | TidyEncounterSheet / TidyEncounterSheetHost | Retrato próprio, contagem, ND/XP, orçamento por grupo e atalho que abre distribuição real de saque. XP de personagem não existe no sistema atual, portanto não há concessão automática nem níveis derivados de XP. |
| EncounterMembersTab.svelte, MemberNameColumn e registry/features/columns.ts | EncounterMembersTable / EncounterBlueprintEditor | Busca, pins, seções, colunas, ordenação de ações, fórmula, quantidade, CA/PV e XP; ND/quantidade no nome se a tabela estreitar. Mutação da composição no Modo Edição, com revisão do Host. |
| MembersTabSidebar e EncounterSkills | GroupStatisticsSidebar / tidy-encounter | Idiomas, deslocamento, sentidos, especiais, maiores perícias e ênfase do membro. Percepção/Intuição no modo recolhido, todos os valores conhecidos ao expandir; dados de forma/defesas efetivos do Host para tokens, bloco publicado para modelos. Valores passivos não fornecidos permanecem desconhecidos. |
| EncounterCombatTab.svelte | EncounterPlanPanel / EncounterCombatPanel | Pré-rolagem privada por posição, surpresa, visibilidade, inclusão, iniciativa manual, ações de covil/eventos sem token, preparação e início do combate autoritativo. Planos reutilizáveis persistem por variante; posições são remapeadas ao instanciar. |
| EncounterInventoryTab.svelte | EncounterTreasureTab | Itens reais de compêndio, metadados, busca, categorias, pins, colunas, seções, quantidade, moedas e transferências; não cria portadores fictícios. |
| EncounterDescriptionTab.svelte | EncounterDescriptionTab | Resumo e descrição privados separados, copia/edição, ênfase segura, prévia, revisão e persistência. Não importa ProseMirror, UUID links ou documentos Foundry. |

## Diferenças restantes verificadas

- Tidy permite criar placeholders de membros específicos (inclusive todos) no combate sem colocá-los. O VTT oferece eventos sem token e plano por posição; um evento não é uma criatura virtual com ficha, PV e ações. Isso requer desenho cuidadoso do vínculo com a criação posterior do token, sem duplicar combatentes.
- A configuração de colunas/ações e seções da aba de combate ainda é fixa: os controles do plano e do combate ativo são nativos, mas não usam o mesmo registro de layout que a tabela de membros.
- Tidy aceita o arraste de documentos NPC para o encontro; hoje o VTT usa busca de criaturas e editor de composição/variantes. O arraste de criaturas diretamente do Compêndio exige escolher a variante e posição, sem criar tokens implicitamente.
- Edição de narrativa usa a mesma sintaxe de ênfase segura da biografia de NPC, não o editor rico Foundry. Integrações de documentos, links e extensões específicas daquele sistema não são equivalentes nativas.
- A concessão de XP é condicional ao sistema de progressão em Tidy. O VTT não possui saldo de XP do personagem (ver decisões 0156, 0170, 0336); não acrescentar regras de progressão apenas para imitar um botão.

Decisões 0330–0337 registram a implementação. Nenhuma preferência de layout altera os dados ou turnos autoritativos.

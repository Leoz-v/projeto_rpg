# 0360 — Classificação nativa de consumíveis

**Contexto.** Tidy Quadrone (commit `37992034572c9e3fad13cd12cd8905af092f7b5c`, `ItemConsumableDetailsTab.svelte`) usa o tipo e os subtipos de consumíveis publicados no [config do sistema dnd5e](https://github.com/foundryvtt/dnd5e/blob/master/module/config.mjs#L1685-L1729). Equipamentos do VTT só distinguiam consumo por unidade; poções e pergaminhos eram categorias mágicas próprias.

**Decisão.** Campos opcionais `consumableType` e `consumableSubtype` em definições físicas consumíveis: nove categorias da referência, seis subtipos de munição e quatro de veneno, validados conjuntamente. A ficha de definição edita a classificação com seletores condicionais; ficha de inventário e NPC leem a definição real. O Compêndio filtra tanto categorias quanto subtipos de consumíveis, inclusive publicados e pacotes ativos. Modelos nativos de consumíveis mundanos e mágicos entram no editor completo sem pressupor efeitos. SRD classificado apenas onde a própria entrada indica o tipo; categorias mágicas legadas continuam reconhecidas.

**Alternativas descartadas.** Não há inferência pelo nome livre; não há campos de dano/recuperação/propriedades do Foundry sem mecânica correspondente; não se transforma uma varinha recarregável em consumível apenas por sua categoria mágica.

**Consequências.** Classificação não altera quantidade, consumo, custos, dano, carga, atividade nem identificadores existentes. A propriedade `consumable`, as atividades reais e as referências de munição permanecem a fonte de verdade das regras. Definições sem classificação seguem válidas; nenhuma migração de campanha necessária.

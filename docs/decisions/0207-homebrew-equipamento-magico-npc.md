# 0207 — Equipamento mágico homebrew em NPCs

## Contexto
A publicação aceita armas, armaduras e escudos de bônus fixo desde a nota 0200, mas a derivação NPC ainda limita itens mágicos aos IDs SRD previamente autorizados.

## Decisão
Mover o validador fechado de equipamento mágico fixo para os schemas do motor, sem alterar os critérios de publicação. As funções `npcWeaponDefinition` e `npcArmorDefinition` aceitam também IDs homebrew que passam por esse mesmo validador. Continuam valendo base SRD fixa, bônus inteiros 1–3, ausência de variantes, cargas, sintonização e efeitos extras. Preservar todas as permissões, treinamento, seleção de CA, referências de instância e regras de munição dos NPCs. Não expandir a lista de itens SRD especiais nem duplicar o validador no Host.

## Consequências
Sem mudança de schema, protocolo ou banco; somente ampliação da derivação nativa. Testes do motor e HostSession cobrem publicação, ataque, consumo de munição, CA e rejeição de variantes/base/bônus inválidos. O bloco original do monstro permanece imutável.

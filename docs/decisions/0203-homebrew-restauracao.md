# 0203 — Poções homebrew de restauração

## Contexto
Elixir of Health e Potion of Vitality usam a parte nativa de restauração; o editor ainda não a publicava. Tidy não declara um campo de remoção de condições em atividades.

## Decisão
Publicar uma única parte `restore` em poção consumível carregada, sem efeitos adicionais, de um alvo. Permitir condições distintas dentre blinded, deafened, paralyzed e poisoned, e remoção de toda Exaustão opcional, pelo menos uma opção. Configurar na criação e exibir dados fixos na ficha; não mapear remoção para aplicação de efeitos Tidy. O Host usa a resolução e consumo existentes, com as mesmas permissões dos consumíveis SRD.

## Consequências
Protocolo 149, sem migração. Testes de publicação, projeção e uso autorizado com consumo. Sem mudanças na regra SRD, ressurreição, cura de doenças ou restauração arbitrária de recursos.

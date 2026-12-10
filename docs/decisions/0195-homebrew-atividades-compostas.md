# 0195 — Atividades compostas homebrew

## Contexto
Os perfis ofensivos e temporários anteriores admitiam uma única parte nativa. O executor já tem `inSequence` para mudanças atômicas.

## Decisão
Permitir um perfil de poção de cura seguida de buff temporário, projetado como uma atividade Cura com vínculo ao grupo de efeitos. Validar o uso próprio em combate e executar as partes em sequência com estado atualizado, em uma mudança e consumo único. Permitir 1–3 componentes de dano no perfil ofensivo existente. Não alterar o fluxo dos itens SRD nem permitir combinações arbitrárias.

## Consequências
Protocolo 141, sem migração. Testes de tradução, limites, consumo, cura, expiração e proposta única. Progressões, outros arranjos de partes e edição de definições publicadas permanecem pendentes.

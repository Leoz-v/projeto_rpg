# 0190 — Cura e proteção homebrew executáveis

## Contexto
A interface Tidy (0189) permitia apenas metadados e detalhes de armas. Os perfis de uso e efeitos do motor já executam cura, consumo e bônus de CA.

## Decisão
Permitir publicação de cura simples de um alvo (incluindo PV temporários) e um único bônus passivo de CA de 1 a 3 em anel ou item maravilhoso. Criar modelos editáveis e traduzir apenas a projeção canônica de atividade Cura e efeito Bônus de CA da ficha Tidy. A validação nativa no Host recusa outras semânticas e fórmulas excessivas; não há interpretação de expressões arbitrárias. O motor existente resolve o uso e a sintonização.

## Consequências
Protocolo 136; sem migração adicional. Efeitos múltiplos, conjuração, progressão, alteração de itens publicados e demais atividades continuam fora do escopo. Testes cobrem projeção, recusa e execução real no Host.

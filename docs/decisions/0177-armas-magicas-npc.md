# 0177 — Armas mágicas de NPC

## Contexto
O inventário referencia a arma mágica e a arma física base separadamente. Usar a arma base sem validar efeitos pode automatizar incorretamente armas especiais.

## Decisão
Subconjunto explícito Weapon +1/+2/+3, Vicious Weapon e Frost Brand. Resolver base com as mesmas restrições do catálogo, variante, sintonização sem pré-requisitos específicos e efeitos incondicionais `attack.weapon`, `damage.weapon` e `extra_damage` da própria arma. Aplicar os dados pelo fluxo de dano existente. Frost Brand deixa resistência e demais propriedades ao mestre, com aviso na ficha e no log. Outras armas mágicas são recusadas até implementar suas regras próprias. Usar as ações e persistência existentes, sem alterar protocolo.

## Consequências
Não automatiza efeitos condicionais, uso de cargas, armas que retornam, mudança de tipo/propriedades, bônus de salvaguarda ou efeitos defensivos de armas. Não altera ataques publicados no bloco.

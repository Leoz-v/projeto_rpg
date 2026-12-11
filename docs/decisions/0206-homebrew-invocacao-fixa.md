# 0206 — Consumível homebrew de invocação fixa

## Contexto
O Host já resolve invocações de itens e o inventário nativo oferece posicionamento, mas o catálogo homebrew e atividades da ficha Tidy não cobriam essa capacidade.

## Decisão
Permitir um consumível maravilhoso carregado com uma única besta SRD (gato, coruja, rato, corvo ou lobo), quantidade 1, alcance 30 ft, iniciativa após invocador, desaparecimento a 0 PV ou com o invocador, máximo ativo 1 por fonte/invocador. Duração de 1 hora acompanhada manualmente. Reutilizar `summon.place`, `summon.dismiss` e `SummonForm`. O adaptador Tidy expõe somente ofertas derivadas do Host. Não admitir blocos próprios, fórmulas, concentração, sorteio ou invocação ilimitada por fonte.

## Consequências
Protocolo 152, sem migração. Testes de publicação, projeção, roteamento, autorização, consumo atômico e limite ativo. O posicionamento visual ainda requer validação E2E específica.

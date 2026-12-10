# 0205 — Óleo homebrew temporário de arma

## Contexto
Oil of Sharpness já usa `buff.weapon` e ajustes ligados à instância. O catálogo homebrew não aceita efeitos de arma arbitrários.

## Decisão
Permitir uma única parte `buff` de consumível carregado, bônus iguais 1–3 de ataque/dano, arma própria corpo a corpo não mágica cortante ou perfurante, duração até o início do próximo turno. Reutilizar validação, vínculo de arma e expiração do Host. Recusar fora de combate, alvo alheio, arma inválida, capacidade excedida ou outro ajuste de bônus de arma ativo. Reaplicar o mesmo óleo renova, sem acumular. Configurar bônus na criação e exibir na ficha Tidy.

## Consequências
Protocolo 151, sem migração. Testes de schema, projeção, consumo, isolamento e expiração. Não altera Oil of Sharpness do SRD nem admite encantamento permanente, scripts ou munição mágica própria.

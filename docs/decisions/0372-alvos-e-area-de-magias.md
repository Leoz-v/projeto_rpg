# 0372 — Alvos e área de efeito das magias na ficha

## Contexto
A ficha Quadrone original separa alvos de área, permite selecionar formato e dimensões e editar quantidade e múltiplos gabaritos. A ficha nativa usava um editor genérico para área e mantinha a quantidade de alvos dentro de cada parte da resolução.

## Decisão
- Controles de Detalhes expõem a quantidade de cada parte que usa count: ataques, aplicações de dano ou máximo de alvos, com acréscimo opcional por círculo acima. Não há campo global concorrente. O ataque com arma continua limitado ao alvo do fluxo existente, e o teleporte tem sujeito próprio.
- O seletor de área oferece sem área, esfera, cilindro, cone, linha, cubo e emanação conforme AreaSchema. Dimensões em pés (múltiplos de cinco), origem fixa ou configurável conforme o formato, até dez áreas apenas para os formatos já suportados. Trocar de formato mantém dimensões e quantidade compatíveis; remove campos do formato anterior que não pertencem ao novo.
- Definições e referências mostram alvos e geometria separadamente, incluindo as quantidades efetivas projetadas pelo motor quando disponíveis. A edição continua vinculada ao mesmo rascunho usado em Atividades e validada pelo Host.

## Limites
Não portar tipos de alvo, filtros de criatura, gabaritos contíguos, unidades alternativas nem outras regras do Foundry não existentes no contrato nativo. As exceções da magia permanecem no texto original; não são aplicadas automaticamente. A mudança é de editor e projeção IPC, sem novo schema de sessão, protocolo ou comportamento do motor.

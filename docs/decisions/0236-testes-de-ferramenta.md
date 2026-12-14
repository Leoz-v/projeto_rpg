# 0236 — Testes de ferramenta

## Contexto

O SRD 5.2.1 prevê testes de atributo com ferramentas. O compêndio já descrevia as ferramentas, mas a ficha não oferecia rolagens.

## Decisão

- Derivar testes de ferramentas conhecidas ou no inventário no motor. O atributo padrão vem do compêndio; atributo e perícia contextuais são escolhas explícitas.
- Usar o maior multiplicador de proficiência aplicável, sem acumular bônus; conceder Vantagem quando ambas as proficiências são pertinentes. Reutilizar condições, efeitos, regras de d20 e inspiração existentes.
- O Host valida e calcula o teste antes de rolar. Estender `SheetRollTarget`, elevar o protocolo a 166 e integrar a ficha e os favoritos Tidy ao mesmo `roll.d20`.
- Manter Utilize e sua CD como referência, com adjudicação do mestre. O fluxo de blocos de NPC e a automação de fechaduras e armadilhas ficam fora deste PR.

## Alternativas descartadas

Calcular modificadores no renderer ou associar uma perícia fixa a cada ferramenta: duplicariam regras ou ignorariam o contexto.

## Consequências

Sem migração de banco. Host e clientes precisam da mesma versão do protocolo. Testes de regressão cobrem motor, sessão e projeção da ficha; a execução da suíte e a verificação E2E ainda são necessárias.

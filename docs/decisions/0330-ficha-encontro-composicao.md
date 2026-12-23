# Ficha de encontro: composição e orçamento (primeira etapa)

## Contexto

A ficha Quadrone apresentava formulários genéricos acima de uma lista de tokens. O Tidy original separa a composição do encontro da colocação no mapa, oferece modo de edição, resumo no cabeçalho e estatísticas/orçamento da equipe adversária. A revisão usa Tidy upstream em 18edc48e4a9d521dcb1123c5457391da7da21bdd.

## Decisão

- A ficha React mantém dois modos explícitos: jogo (resumo do mapa, tokens do encontro salvo ou prévia da variante) e edição (composição por criatura do compêndio, quantidades mínima/máxima, variantes e posições relativas).
- O editor e a colocação reaproveitam o contrato de modelos já existente (nota 0244); aumentar quantidade acrescenta posições, sem reescrever offsets, equipamentos nem saque. O JSON avançado continua disponível para equipamento e saque. Rascunhos rejeitam revisões obsoletas e não gravam valores derivados.
- O cabeçalho resume quantidade, tipos, XP e moedas; quando disponível apresenta retrato já associado a um membro. A barra usa o motor SRD de orçamento, com grupo de referência selecionável, máximo planejado explícito e indicação de metadados/níveis incompletos.
- As estatísticas de criaturas reutilizam a estrutura de atributos de grupo (idiomas publicados, deslocamentos, sentidos, perícias e especiais). São dados publicados do bloco, não uma simulação de efeitos de combate. A seleção de combate prévia de um encontro salvo apresenta somente os tokens daquele encontro; durante combate, a ordem continua autoritativa.
- Não substituir a colocação controlada pelo Host por RNG de regras no renderer. Não agrupar irreversivelmente tokens já colocados: cada instância preserva identidade e PV.

## Alternativas descartadas

Expor somente JSON ou criar tokens fictícios para o planejamento; copiar o runtime Svelte/Foundry; duplicar regras de iniciativa, orçamento ou geração de saque.

## Consequências

Sem alteração de schema, banco ou protocolo nesta etapa. Permanecem em etapas posteriores fórmulas de quantidade e pré-rolagem persistida, retrato próprio do encontro, comandos de combate/eventos integrados, inventário rico e distribuição de prêmios/XP. O modelo avançado e distribuição de moedas continuam funcionais.

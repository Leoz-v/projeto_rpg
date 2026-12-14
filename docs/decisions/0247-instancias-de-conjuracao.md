# 0247 — Instâncias de conjuração de Concentração

## Contexto

A Concentração e os vínculos de efeitos usavam o identificador da magia do compêndio. Uma segunda conjuração da mesma magia podia preservar a área, a invocação e os efeitos anteriores. Uma salvaguarda pendente também podia encerrar a conjuração nova.

## Decisão

Reutilizar o UUID de `spell_cast` como `castingId` gerado pelo Host. Cada conjuração de Concentração substitui a anterior, mesmo com o mesmo `spellId`. Itens que invocam sem entrada de conjuração recebem UUID próprio. Vínculos de condições, ajustes, salvaguardas repetidas, formas, invocações, luzes e duração de gabaritos carregam a identidade correspondente. O Host confere o vínculo antes de aplicar efeitos e resolver salvaguardas atrasadas.

A duração e os dados mecânicos dos gabaritos seguem as notas 0241 e 0242; o vínculo de duração ganha o identificador da conjuração, sem introduzir um segundo mecanismo de expiração.

## Alternativas descartadas

- Manter apenas o identificador do compêndio: não distingue duas conjurações da mesma magia.
- Criar um registro paralelo para cada magia: a identidade de conjuração já existe no Host; um novo registro é desnecessário para esta correção.

## Consequências

O protocolo passa a 170. Os campos novos são opcionais para aceitar o JSON persistido anteriormente e a concentração manual. Não há alteração no esquema SQL. A primeira nova conjuração substitui o vínculo legado; registros sem identificador não permitem distinguir conjurações históricas entre si. O mestre continua podendo encerrar a Concentração manualmente. Testes de regressão cobrem a substituição da conjuração e do gabarito antigo.

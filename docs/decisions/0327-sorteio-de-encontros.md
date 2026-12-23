# 0327 — Sorteio de encontros e ambientes das criaturas

## Contexto

Quem não tem uma tabela pronta ainda precisava montar o encontro à mão. O pedido original era uma opção que gerasse os monstros. O SRD traz o orçamento de XP (nota 0129), mas não diz em que ambiente cada criatura vive.

## Decisão

- **O Host sorteia** com `encounter.generate`: o mestre escolhe dificuldade e, se quiser, ambiente, tipo de criatura e faixa de ND. O grupo vem dos personagens da mesa ou, antes de eles existirem, de quantidade e nível.
- **As regras do sorteio ficam no motor** (`generateEncounter`) e seguem o SRD, p. 202 e 203: o XP cai na faixa da dificuldade, com até duas criaturas por personagem e três blocos diferentes; sem o mestre pedir, nenhuma passa do nível médio do grupo nem tem ND 0. Os companheiros são do mesmo tipo três vezes em quatro.
- **O resultado é uma entrada do chat só do mestre** (`encounter_generated`), que abre a janela de Preparar encontro (nota 0326). Os jogadores recebem uma entrada silenciosa, sem aviso na tela.
- **Quando o filtro é fraco demais,** o Host devolve o mais perto que coube e avisa. Sem nenhuma criatura possível, recusa e diz o que mudar.
- **Ambientes:** `packages/rules-engine/src/content/monster-environments.json` classifica as 330 criaturas do SRD. É uma sugestão nossa, feita pelo que a criatura é, sem consultar livros. O mestre a muda por campanha (`monsterEnvironments`), inclusive para o homebrew, que começa sem ambiente.

## Alternativas descartadas

- **Sortear na tela:** contraria a autoridade do Host e o RNG dele.
- **Usar os habitats dos livros:** não estão no SRD.
- **Um campo de ambiente no bloco da criatura:** mudaria o schema do SRD e obrigaria a copiar o monstro para trocar o ambiente dele.
- **Procurar a composição ótima:** daria sempre os mesmos grupos; 300 tentativas ao acaso acertam a faixa em todos os níveis (`encounter-generator.test.ts`).

## Consequências

`PROTOCOL_VERSION` sobe para 278 e o banco da campanha ganha a coluna `monster_environments_json`. O sorteio usa o XP comum, não o do covil, e não considera a sinergia entre as criaturas: a revisão do mestre continua necessária.

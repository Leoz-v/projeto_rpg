# 0129 — Cálculo de encontros

## Contexto

O 22c é a terceira parte do conteúdo fora da importação (nota 0127). A p. 202 do SRD traz o guia dos encontros de combate em três passos:
1. escolher a dificuldade (baixa, moderada ou alta);
2. somar o orçamento de XP do grupo (a tabela "XP Budget per Character", pelo nível de cada personagem);
3. gastar o orçamento com o XP dos blocos.

## Decisão

- **Dados:** um importador novo, `import_encounters.py`, lê a tabela da página e gera `encounters.json`. Ele confere os 20 níveis e que os valores crescem com o nível e com a dificuldade, e confere que os dois exemplos do texto (50 × 4 = 200; 225 × 5 = 1.125) batem com ela.
- **Motor:** `EncounterBudgetSchema`, `encounterBudget` (soma a linha do nível de cada personagem) e `encounterDifficulty` (onde o XP cai: baixa, moderada, alta ou acima de alta), no subcaminho `rules-engine/encounters`. A tela usa sem carregar o compêndio.
- **IPC:** a busca de monstros devolve o XP e o XP no covil.
- **Tela:** a seção "Encontro" no painel do mestre:
  - o grupo: os personagens da mesa, pelo nível da ficha, com a opção de tirar alguém;
  - os monstros vivos do mapa ativo (sem as invocações), também com a opção de tirar;
  - os monstros planejados pela busca, com a quantidade;
  - "no covil" usa o XP do covil dos blocos que o têm;
  - o XP total, a dificuldade e o orçamento nas três faixas.
- **Sem mudança de protocolo nem de banco:** é uma conta da tela, e nada muda na mesa.

## Alternativas descartadas

- **A conta no Host:** não há estado nem regra a proteger, só uma consulta do mestre.
- **A tabela como constante no código:** ela é dado do SRD; vem do PDF por um importador, como o resto.

## Limites conhecidos

- **O nível vem da ficha calculada:** um personagem sem ficha (sem atributos) não entra no grupo.
- **As criaturas invocadas pelos jogadores** ficam de fora da soma; os monstros invocados por monstros também (são invocações).
- **O planejamento** fica só na tela de quem abriu o painel e se perde ao fechar o app.

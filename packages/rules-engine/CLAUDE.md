# Motor de regras

TypeScript puro: nunca importar `react`, `pixi.js`, `electron` ou `node:*`. Toda regra de D&D vive aqui, e só aqui.

- **Motor de regras (`packages/rules-engine/`, nome do pacote: `rules-engine`):** TypeScript puro, sem dependência de UI, Electron ou APIs do Node. Contém schemas Zod, cálculo de ficha derivada, resolução de ações/efeitos e gerador de RNG auditável/injetável. Exporta `rules-engine` (tudo, incluindo o compêndio) e 29 subcaminhos sem o compêndio (`schemas`, `math`, `space`, `areas`, `hit-points`, `rest`, `counterspell`, `spell-slots`, `spells`, `resources`, `monster-uses`, `item-use`, `item-activity-costs`, `npc-activity-costs`, `multiattack`, `vision`, `inspiration`, `damage-reactions`, `metamagic`, `forms`, `encounters`, `travel`, `coins`, `containers`, `conditions`, `feature-uses`, `bastions`, `random-tables` e `convert` — nota 0148): o que roda no renderer ou em `src/shared/` importa dos subcaminhos, para o compêndio não entrar no pacote da tela (conferido por `src/main/renderer-bundle.test.ts`, nota 0266).
- Pastas: `src/schemas/` (Zod), `src/engine/` (ficha derivada, ações, condições, RNG), `src/convert/` (conversores de texto, nota 0148), `src/content/` (dados nossos que complementam o SRD), `src/srd/` (compêndio em JSON, com carregamento validado) e `srd-source/` (PDF oficial e importadores em Python, fora do app, nota 0008).

## Regras de D&D 2024

- **Modelagem específica de D&D 2024:**
  - Antecedentes (*Backgrounds*) concedem os aumentos de atributo (ASI) e um Talento de Origem (*Origin Feat*); Espécies não concedem ASI.
  - Armas declaram Maestrias (*Weapon Masteries*: *Cleave, Graze, Nick, Push, Sap, Slow, Topple, Vex*) como ganchos declarativos no schema.
  - Precedência de regras: fórmulas de CA não se acumulam (aplica-se a maior base + bônus planos); Vantagem e Desvantagem anulam-se mutuamente independente da quantidade; Exaustão segue os níveis 1–6 (`-2` por nível em testes d20 e `-5 ft` de deslocamento por nível).

## Modelo de dados

- **Tudo é dado com schema validado** (Zod): criaturas, itens, magias, ações, efeitos, classes, espécies, antecedentes, talentos.
- **Validação na borda:** todo dado persistido, recebido via IPC ou trafegado na rede passa por schemas Zod.
- **Um único motor de regras/efeitos** interpreta esses dados — usado por criaturas, itens e personagens.
- **Ações são declarativas**, ex.: ataque `+5`, dano `2d6+3` cortante, teste de CON CD `13` ou condição envenenado. O motor resolve a proposta e o mestre pode confirmar ou aplicar override.
- **Personagem = lista ordenada de escolhas de construção** (espécie, antecedente, níveis de classe, subclasse, talentos, ASIs, magias conhecidas/preparadas). Muda raramente.
- **Inventário é estado separado da lista de escolhas.** Muda com frequência (pegar itens, gastar poções, equipar/desequipar). Itens equipados/sintonizados geram efeitos que entram no cálculo da ficha.
- **Cada fonte declara o que concede por nível** (proficiências, características, resistências, magias, escolhas pendentes).
- **A ficha é sempre calculada** a partir de: escolhas + o que cada fonte concede + efeitos do inventário + ajustes do mestre. Nunca editar o resultado derivado à mão.
- **Subir de nível = adicionar uma escolha.** O sistema lista o que o nível exige e não conclui com escolhas pendentes.
- **Ajustes do mestre** (bênçãos, maldições, itens caseiros) entram como uma camada de efeitos declarativos por cima, preservando o cálculo base.

## Testes

- O motor de regras deve ter testes unitários abrangentes em `packages/rules-engine`.
- **Personagens de referência** em `packages/rules-engine/tests/fixtures/` (ex.: `dwarf-fighter-5.json`, `elf-wizard-7.json`) com fichas conferidas manualmente ponto a ponto (CA, PV, ataques, CD de magia, perícias, resistências); testes verificam que o cálculo chega exatamente nelas.

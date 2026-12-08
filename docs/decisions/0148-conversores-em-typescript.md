# 0148 — Conversores de texto em TypeScript

## Contexto

O item 8 da Fase 10 (nota 0092) leva os conversores de texto da importação do SRD para o motor, em TypeScript. O editor de conteúdo (nota 0084) vai usá-los no "colar e converter": o usuário cola o texto de um bloco (de um livro que tenha, ou do próprio homebrew), o conversor preenche o formulário, e ele revisa antes de salvar.

Hoje os importadores ficam em Python, em `srd-source/tools/` (nota 0008). Eles fazem três coisas juntas:
- extraem o texto do PDF;
- leem o texto com regras genéricas: o cabeçalho, as ações, as salvaguardas, o dano, as condições e as áreas;
- aplicam a curadoria, item a item.

## Decisão

Escolhas do usuário (07/12/2026):

- **O TS faz a leitura do texto; o Python fica.**
  - A leitura genérica vai para `rules-engine/convert`, TypeScript puro, sem Node, como o resto do motor.
  - O Python segue com a extração do PDF e a curadoria.
  - O importador grava também o texto de cada bloco num fixture, em `tests/srd/`. Um teste roda o conversor TS sobre todo o SRD e exige o mesmo JSON do compêndio. Fica de fora da comparação só a curadoria presa a uma entrada específica.
  - Assim, uma regra nova num lado e não no outro quebra o teste.
- **Seis conversores, um PR cada, nesta ordem:**
  - **24a:** monstros;
  - **24b:** magias;
  - **24c:** itens;
  - **24d:** talentos;
  - **24e:** antecedentes;
  - **24f:** espécies.
- **Até onde o conversor vai:**
  - Lê tudo o que o importador lê sem curadoria.
  - Os padrões genéricos da curadoria (um traço reconhecido pelo nome e pelo texto) entram como sugestão: o editor mostra, e o usuário confirma.
  - Nas magias, a resolução (salvaguarda ou ataque, e o dano) vem sugerida para revisão.
  - O resto fica como texto, para o mestre.

### 24a, os monstros

- **`convertMonster(texto, consultas, opções)`:** o texto de um bloco no formato do SRD 5.2.1, com o nome na primeira linha e o tamanho, o tipo e a tendência na segunda. Devolve:
  - `data`, os dados lidos, para o formulário;
  - `creature`, os dados validados pelo `CreatureSchema`;
  - `problems`, o que o texto não deixou ler ou não bateu com a conferência: o dano médio contra os dados, os PV, os modificadores, a Percepção passiva e o XP do ND;
  - `errata`, os erros conhecidos do texto publicado, que ficam como publicados.
- **As consultas:** o id de uma magia e de um item pelo nome. Quem chama passa o compêndio, o do SRD e, depois, o homebrew da mesa. Assim o conversor não carrega o compêndio, e a tela pode usá-lo.
- **Como sugestão para os blocos colados, as tabelas de padrões do importador:**
  - os traços: as regras do d20, as auras, as reações ao dano e ao turno;
  - as reações (Parry, Protective Magic);
  - os efeitos diretos (War Cry);
  - as ações que conjuram magias.
- **Ficam só no Python:** a curadoria presa a um monstro específico.
  - o Shape-Shift e as formas;
  - as criaturas criadas e o Split;
  - a troca de bloco (Incubus Form).
- **O fixture:** `tests/srd/monster-blocks.json`, com o texto de cada um dos 330 blocos, como o `pdftotext` dá depois da limpeza de rodapés. O teste exige:
  - os 330 blocos com o mesmo JSON de `monsters.json`, menos a curadoria por monstro;
  - nenhum problema;
  - exatamente os seis erros conhecidos do SRD.

### 24b, as magias

- **`convertSpell(texto)`:** o texto de uma magia no formato do SRD 5.2.1, com o nome na primeira linha e o círculo, a escola e as classes na segunda ("Level 3 Evocation (Sorcerer, Wizard)" ou "Evocation Cantrip (Wizard)"). Devolve:
  - `data`, os dados lidos, para o formulário: os campos, os componentes, a Concentração, o ritual, as classes, a descrição e a área;
  - `spell`, os dados validados pelo `SpellSchema`;
  - `suggested`, os campos de `data` que são sugestão (`resolution` e `cantripUpgrade`), para o editor pedir a confirmação;
  - `problems`, o que o texto não deixou ler.
- **A resolução sugerida:** a primeira parte que o texto deixa ler, nas frases de sempre do SRD:
  - o ataque de magia ("Make a ranged spell attack"), com o dano, as condições no acerto e os projéteis ("for each ray");
  - a salvaguarda, com o dano, a metade no sucesso, as condições (e a escolha entre elas), até quando duram e a salvaguarda repetida;
  - a cura e os PV temporários, com o modificador de conjuração e os alvos ("Up to six creatures");
  - o dano a mais de um golpe ("takes an extra 2d8 Radiant damage");
  - o acréscimo por círculo, os alvos a mais por círculo e a melhoria do truque.
- **Fica com o mestre:** as outras partes de uma magia com mais de uma, os bônus (`buff`), as restaurações, os retornos da morte e os efeitos do catálogo na falha.
- **No Python não há o par da sugestão:** no SRD, a resolução é toda curada à mão (`spell_resolution.py`). O teste confere a sugestão contra a curada, nas 178 magias que a têm:
  - pelo menos 86 iguais e 109 iguais ou contidas na curada;
  - só duas que a contradizem, conhecidas (Conjure Elemental e Holy Aura).
- **O fixture:** `tests/srd/spell-blocks.json`, com o texto de cada uma das 339 magias. O teste exige o mesmo JSON de `spells.json`, sem nenhum problema, menos a curadoria por magia:
  - a resolução, as invocações e as formas;
  - as áreas que o importador tira (`NO_AREA`: o tamanho de um objeto ou de uma ilusão) ou multiplica (`AREA_COUNT`). No texto colado, a área vem como lida, e o usuário tira.

## Alternativas descartadas

- **Tudo para TypeScript, sem Python:** uma linguagem só, mas um porte de cerca de 5.800 linhas, extração do PDF incluída, sem ganho para o editor.
- **Conversores só para o editor, sem amarrar com a importação:** mais rápido, mas o conversor e o compêndio divergiriam sem ninguém ver.
- **O Python chamar o conversor TS:** a importação passaria a depender do build do motor e do Node; o teste de paridade dá a mesma garantia.

## Consequências

- Uma regra nova de leitura entra nos dois lados, no mesmo PR, e o teste de paridade confere.
- O conversor não conhece o layout de outras fontes além do formato do SRD 5.2.1 (o dos livros de 2024). O que não bater vira problema para o usuário corrigir.
- O editor (nota 0084) ainda não existe: os conversores ficam prontos no motor, com testes, para ele chamar.

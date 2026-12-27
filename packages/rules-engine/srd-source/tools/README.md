# Ferramentas de importação do SRD

Scripts de desenvolvimento para gerar dados do compêndio a partir de `../SRD_CC_v5.2.1.pdf`. Não fazem parte do app nem do build: só são necessários para reimportar o SRD.

## Requisitos

- **Python 3.10+**
- **`pdftotext`** (poppler) no PATH:
  - Windows: vem com o Git for Windows (`/mingw64/bin/pdftotext`) ou com o pacote `poppler`;
  - Linux: `poppler-utils`.

## Scripts

| Script | Gera | Conferência |
|---|---|---|
| `import_spells.py` | `src/srd/data/spells.json` (339 magias; 181 com resolução, curada em `spell_resolution.py`) | classes do cabeçalho de cada magia contra as listas de magias dos capítulos de classe; cada parte da resolução contra o texto (dado base, tipo, atributo da salvaguarda, tipo de ataque, escala por círculo, melhoria do truque, cura e PV temporários, condições e até quando duram, tipos e números dos bônus, citações de apoio) |
| `import_gear.py` | `src/srd/data/tools.json` (37) e `gear.json` (278, com os 14 venenos de exemplo das pp. 197-198, nota 0127, as montarias, os veículos e os serviços das pp. 100-102, nota 0130, e as 100 bugigangas das pp. 26-27, nota 0131) | linhas da tabela contra as descrições (preço), peso dos pacotes contra a soma do conteúdo, itens fabricados e conteúdo dos pacotes existem, proficiências em ferramenta citadas existem, os 14 venenos com tipo e texto, cada montaria com bloco no compêndio, os 7 navios e as 17 linhas de comida e hospedagem |
| `import_magic_items.py` | `src/srd/data/magic-items.json` (258) | variantes transcritas contra as linhas das tabelas (com raridade), itens base existem, cada efeito curado tem o seu trecho de apoio na descrição |
| `item_use.py` | curadoria de usar itens (nota 0074), lida por `import_gear.py` e `import_magic_items.py` | cada uso tem o seu trecho de apoio na descrição, e nenhuma curadoria fica sem item |
| `item_casting.py` | curadoria das magias de itens e da última carga (nota 0075), lida por `import_magic_items.py` | cada magia existe, tem o seu trecho de apoio e cabe nas cargas; CD e última carga contra o texto |
| `item_riders.py` | curadoria do dano extra das armas mágicas (nota 0077), lida por `import_magic_items.py` | cada arma existe e tem o seu trecho de apoio |
| `summons.py` | curadoria das invocações (nota 0119), lida por `import_spells.py` e `import_magic_items.py` | cada invocação tem o seu trecho de apoio, cada criatura existe em `monsters.json`, e nenhuma curadoria fica sem magia ou item |
| `import_traps.py` | `src/srd/data/traps.json` (8 armadilhas de exemplo, pp. 199-201; nota 0128) | o texto vem do PDF; a mecânica e a escala curadas no script têm cada uma o seu trecho de apoio no texto |
| `import_hazards.py` | `src/srd/data/hazards.json` (21 perigos: os do glossário, o ambiente, o medo e o estresse mental, pp. 176-196; nota 0132) | o texto vem do PDF, do título ao fim do trecho; a mecânica curada no script tem cada uma o seu trecho de apoio, e os exemplos das tabelas estão no texto |
| `import_afflictions.py` | `src/srd/data/afflictions.json` (a Possessão Demoníaca e os três contágios de exemplo, pp. 193-194, nota 0133; e as 5 maldições dos monstros, com o texto da ação no `monsters.json`, nota 0137) | o texto vem do PDF, do título ao fim do trecho, com o da recuperação nos contágios; a mecânica curada no script tem cada uma o seu trecho de apoio |
| `import_crafting.py` | `src/srd/data/crafting.json` (as tabelas dos pergaminhos, p. 103, e dos itens mágicos, p. 207, as ferramentas por categoria e os itens comuns de cada ferramenta; nota 0135) | os 10 círculos e as 5 raridades, as citações das regras, cada item do "Craft" das ferramentas resolvido para um id (com as regras por categoria e as exceções) e os exemplos do texto (Plate Armor, Heavy Crossbow) |
| `import_travel.py` | `src/srd/data/travel.json` (as tabelas de ritmo, p. 12, e de terreno, p. 192, com o texto das duas seções; nota 0134) | 3 ritmos com 4/3/2 milhas por hora e 30/24/18 por dia, 11 terrenos, as notas da tabela, as citações do efeito de cada ritmo e as fórmulas do deslocamento especial |
| `import_encounters.py` | `src/srd/data/encounters.json` (o orçamento de XP por personagem, p. 202; nota 0129) | os 20 níveis, uma linha cada, crescendo com o nível e com a dificuldade; os dois exemplos do texto batem |
| `areas.py` | módulo auxiliar de leitura de áreas de efeito, usado por `import_spells.py` e `import_monsters.py` | conferido pelos importadores e pelos testes de paridade em `packages/rules-engine/tests/convert/` |
| `srd_triage.py` | classificação da fila residual do SRD, lida por `automation_backlog.py` | toda chave listada precisa existir no backlog sem duplicidade |
| `automation_backlog.py` | `tests/srd/automation-backlog.json` (backlog da Fase 1.5) | toda exceção listada existe no compêndio e ainda não tem efeito (magias: ainda sem resolução); toda mecânica tem entradas; o teste `automation-backlog.test.ts` confere a classificação de novo, em TypeScript |
| `import_monsters.py` | `src/srd/data/monsters.json` (330 criaturas) | números redundantes de cada bloco (XP e PB pelo ND, PV pela fórmula, modificadores, salvaguardas, perícias, Percepção passiva, iniciativa, dano médio) e referências a magias e itens; erros conhecidos do SRD listados no script |

Uso, a partir da raiz do repositório:

```bash
python packages/rules-engine/srd-source/tools/import_spells.py
python packages/rules-engine/srd-source/tools/import_gear.py
python packages/rules-engine/srd-source/tools/import_magic_items.py
python packages/rules-engine/srd-source/tools/import_monsters.py
python packages/rules-engine/srd-source/tools/import_traps.py
python packages/rules-engine/srd-source/tools/import_hazards.py
python packages/rules-engine/srd-source/tools/import_afflictions.py
python packages/rules-engine/srd-source/tools/import_travel.py
python packages/rules-engine/srd-source/tools/import_crafting.py
python packages/rules-engine/srd-source/tools/import_encounters.py
python packages/rules-engine/srd-source/tools/automation_backlog.py
```

A ordem importa: `import_crafting.py` lê as ferramentas, armas, armaduras e o equipamento já gerados; `import_gear.py` lê armas e armaduras (e o `monsters.json` já gerado, para conferir as montarias; nota 0130), e `import_monsters.py` lê magias, armas, armaduras, ferramentas e equipamento para resolver referências. O `import_spells.py` lê o `monsters.json` já gerado (as Feras de Nível de Desafio 0 do Find Familiar; nota 0119).

Cada script imprime as contagens, as inconsistências conhecidas do SRD e os problemas encontrados. Sai com código 1 se houver problema. Depois de rodar, confira o `git diff` do JSON e rode `pnpm --filter rules-engine test`.

## Regras

- **O JSON gerado é a fonte da verdade.** Uma correção pontual pode ser feita direto no JSON. Se for um erro de extração que se repete, corrija o script e gere de novo, para a próxima reimportação não desfazer a correção.
- **Curadoria nova (efeito, uso, magia, carga, invocação) entra no script, não só no JSON.** Rodar todos os scripts na ordem acima tem que reproduzir os arquivos sem diferença. Os conversores do editor de conteúdo (`packages/rules-engine/src/convert/`, nota 0148; roadmap, Fase 10, item 8) espelham a leitura genérica destes scripts e são conferidos contra o compêndio pelos testes. Os PRs 13a a 13c curaram os itens só no JSON, e a nota 0119 levou essa curadoria de volta para os scripts.
- Um script novo entra nesta pasta com a sua linha na tabela acima e uma conferência independente.

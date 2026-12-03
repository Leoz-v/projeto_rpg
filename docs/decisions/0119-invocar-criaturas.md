# 0119 — Invocar criaturas

## Contexto

A frente de invocações e formas (nota 0092) tinha 21 entradas em `summons`: itens que criam criaturas, o Wild Companion, o Wild Shape e as ações e os traços de monstro que criam criaturas ou trocam de forma. As magias que fazem o mesmo (Find Familiar, Animate Dead, Create Undead, Polymorph…) estavam em `gm`.

Escolhas do usuário (03/12/2026), todas as recomendadas:
- **as magias entram na frente.** As que têm bloco próprio no texto (Find Steed, Summon Dragon, Giant Insect) ficam para um PR à parte, que transcreve esses blocos com a escala por círculo;
- **quem invoca põe a criatura no mapa,** dentro do alcance. O token nasce do bloco do compêndio, com o jogador como dono, e entra no combate;
- **o Wild Shape e o Polymorph serão uma camada de forma na ficha derivada** (21c), não um token à parte;
- **o fim é automático** (Concentração, 0 PV), com um botão para o mestre e o dono encerrarem.

A frente foi dividida em quatro PRs: 21a invocar criaturas (este), 21b os monstros que criam criaturas, 21c as formas, 21d os blocos que ficam dentro das magias.

## Decisão

- **Dado declarativo `summon`** (`schemas/summon.ts`) na magia, no item e na variante. Ele traz:
  - as opções: o bloco, quantas, `perSlot` a mais por círculo acima e `minSlot`;
  - `random`: o Host sorteia a criatura (Bag of Tricks);
  - `range`;
  - `initiative`: `after` para agir logo depois de quem invocou, `own` para rolar a própria;
  - `vanish`: some a 0 PV;
  - `concentration`: o item que se mantém com Concentração;
  - `unique`: uma de cada vez (Find Familiar);
  - `duration`, como texto.
- **O motor** (`engine/summons.ts`) calcula as opções no círculo usado (`summonChoices`, `summonView`) e confere as escolhas: somadas, até a menor quantidade das opções usadas (`checkSummonPicks`). Exemplo: no Create Undead em 8º círculo, cinco Ghouls ou dois entre Ghasts e Wights. Ele também ordena a iniciativa com quem segue outro combatente (`sortWithFollowers`).
- **O Host** (`src/main/session/summons.ts`):
  - `summon.place` cria os tokens a partir do `spell_cast` (uma vez por conjuração) ou do item no inventário. O item gasta uma carga, ou uma unidade se é consumível. Quem invoca precisa estar no mapa, e cada criatura aparece dentro do alcance;
  - no combate, as criaturas `after` entram com `follows`, e as `own` rolam a iniciativa;
  - o Ring of Djinni Summoning começa a Concentração no próprio item;
  - `summon.dismiss` tira a criatura;
  - depois de cada mudança, `endedSummons` tira as criaturas que somem a 0 PV e as mantidas por uma Concentração que acabou. Isso roda no mesmo lugar do `endedFeatures` da Rage (nota 0078).
- **Tela:**
  - "invocar…" no `spell_cast` e "invocar" na linha do inventário (que também aparece na gaveta de inventário da ficha do Tidy);
  - um clique no mapa por criatura, com o espaço dela como prévia (o modo de posicionar áreas da nota 0099);
  - "Dispensar invocação" no HUD do token.
- **Conteúdo:**
  - Find Familiar, com as 24 Feras de Nível de Desafio 0 do compêndio, Animate Dead e Create Undead;
  - Bag of Tricks (três cores, como variantes), os quatro controladores de elementais (um uso por amanhecer, como carga), Elemental Gem (quatro gemas, consumível), as Figurines of Wondrous Power (menos a Ebony Fly), Horn of Valhalla, Ring of Djinni Summoning, Efreeti Bottle e Staff of the Python;
  - Wild Companion: o Find Familiar com um espaço ou com um uso de Wild Shape (`free_cast` com `spellId`).
- **Banco:** a coluna `summon` nos tokens (migração nova).
- **Protocolo:** `PROTOCOL_VERSION = 76`.
- **Ferramentas:**
  - a curadoria das invocações fica em `srd-source/tools/summons.py`, com as citações do SRD conferidas;
  - os importadores voltaram a reproduzir os dados exatamente. Os PRs 13a a 13c tinham curado 41 itens só no `magic-items.json`; essa curadoria foi para `item_casting.py` (as magias e as cargas por amanhecer), `item_use.py`, `item_riders.py` e o `EFFECTS` do importador, cada uma com as suas citações;
  - a triagem (`srd_triage.py`) e o `automation_backlog.py` também voltaram a reproduzir o `automation-backlog.json`: os PRs 12c a 13c tinham tirado entradas do JSON à mão;
  - regra nova no README das ferramentas: curadoria entra no script, e rodar todos os scripts não muda nada. Os conversores do editor de conteúdo vão partir deles.

## Alternativas descartadas

- **Um token comum do mestre com nota:** não resolve a dor 3 ("criar tokens de inimigos é trabalhoso"), e o fim automático pede saber quem invocou.
- **Sempre depois de quem invocou na iniciativa:** o SRD diz em cada fonte. O Find Familiar e o Animate Dead rolam a própria iniciativa; os itens agem logo depois de quem os usou.
- **Uma criatura por intent:** o Animate Dead e o Create Undead criam várias de uma vez. Uma conjuração deve gastar uma vez só.

## Limites conhecidos

- **Durações em horas e dias** (o controle por 24 horas, a Figurine por 6 horas, a recarga de 7 dias) ficam com a mesa: a duração vai no token e no chat.
- **O tipo de criatura do familiar** (Celestial, Fey ou Fiend) e o familiar do Wild Companion sumir no Descanso Longo são texto. Um druida com o Find Familiar também pelo Magic Initiate fica com o uso grátis do talento, não com o do Wild Shape: a ficha guarda um uso sem espaço por magia.
- **Efreeti Bottle e Horn of Valhalla:** a tabela do primeiro uso e os espíritos hostis sem o requisito ficam com o mestre (ele pode dispensar e criar o token dele).
- **Staff of the Python:** voltar a ser cajado é dispensar. O cajado destruído a 0 PV fica com a mesa.
- **Só personagens invocam,** por magia ou item. As invocações dos monstros entram no 21b.
- **Espaço desocupado:** o Host confere o alcance e o mapa, não se o espaço está livre.

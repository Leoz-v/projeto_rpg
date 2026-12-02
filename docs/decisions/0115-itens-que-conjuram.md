# 0115 — Itens que conjuram

## Contexto

A frente de itens (nota 0092) tem 47 itens no backlog. A divisão escolhida pelo usuário em 02/12/2026 tem três PRs:
- **13a (esta nota):** os 21 itens que conjuram magias do compêndio;
- **13b:** os efeitos na ficha e na defesa;
- **13c:** o ataque e as reações.

A conjuração por item já existia (nota 0075: cargas, CD do item, recuperação ao amanhecer, cargas a mais para subir o círculo). Os 21 itens precisavam quase só de dados, mais algumas peças:
- **bônus de ataque fixo:** o Circlet of Blasting conjura Scorching Ray com +5;
- **sem Concentração:** as poções que dão o efeito de uma magia e o Detect Thoughts e o Suggestion das Crystal Balls;
- **a poção que conjura:** beber gasta a poção e não é "conjurar com as mãos";
- **itens sem cargas na tela:** ela só oferecia conjurar nos itens com cargas. O Wind Fan (nota 0102) já ficava sem o botão.

## Decisão

- **No item:**
  - `casting.attackBonus` substitui o bônus de ataque de quem segura, como a `saveDc`;
  - `noConcentration` na magia do item: o `spell_cast` sai com `concentration: false` e uma nota, e o Host não liga a Concentração.
- **Poção que conjura:** num item consumível, o `item.cast` gasta uma unidade (com nota) e não confere a armadura sem treinamento nem a Rage.
- **"Uma vez por amanhecer" sem cargas no texto:** uma carga só, que volta ao amanhecer (Cape of the Mountebank, Circlet of Blasting, Suggestion da Crystal Ball of Telepathy). O Chime of Opening tem 10 cargas sem recarga e se quebra na última.
- **Na ficha:** a linha do inventário de um item sem cargas leva `spells`, as magias que custam 0, e a tela usa o mesmo controle de conjurar, sem os botões de carga.
- **Necklace of Prayer Beads:** as seis contas como magias à vontade, cada uma com a nota "só com essa conta; uma vez por amanhecer". As contas que o colar tem são decididas ou sorteadas pelo mestre, e a mesa controla o uso de cada uma.
- **As restrições do texto viram notas:** "só em você" (Ring of Jumping, Water Walking, Boots of Levitation), "acaba se o chapéu sair", a fumaça do Cape of the Mountebank, a Visão Verdadeira da Crystal Ball of True Seeing.
- **Protocolo:** sem mudança nas mensagens (o compêndio fica embutido no app).

## Alternativas descartadas

- **Um contador de usos por magia** (para o colar e o "uma vez por amanhecer" de uma magia só): uma carga de item cobre os casos do SRD com uma magia limitada; o colar depende das contas, que só o mestre sabe.
- **As poções como uso de item (`use`) com um estado:** perderia a magia estruturada (o Detect Thoughts com a salvaguarda, o Animal Friendship no 3º círculo).

## Limites conhecidos

- **Necklace of Prayer Beads:** o Host não sabe quais contas o colar tem nem quais já foram usadas no dia.
- **"Só em você":** o alvo da magia não é travado; vale a nota.
- **Crystal Ball of Mind Reading e Telepathy:** o fim junto com o Scrying fica com a mesa.
- **Poção:** a de Gaseous Form dura 1 hora pela nota; a duração da magia não muda no `spell_cast`.

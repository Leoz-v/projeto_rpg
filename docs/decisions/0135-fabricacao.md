# 0135 — Fabricação

## Contexto

O 23e é a quinta parte do resto do SRD (nota 0131). A fabricação está em dois lugares:
- **"Crafting Nonmagical Items" (p. 103):**
  - a ferramenta da descrição de cada ferramenta ("Craft"), com proficiência; quem ajuda também precisa da proficiência;
  - a matéria-prima vale metade do preço (para baixo);
  - os dias de 8 horas são o preço em PO ÷ 10 (a fração vira um dia), divididos por quem trabalha (normalmente, um ajudante);
  - a **Potion of Healing:** Herbalism Kit, 25 PO e 1 dia;
  - os **Spell Scrolls:**
    - o Arcanismo ou a proficiência com Calligrapher's Supplies, e a magia preparada em cada dia;
    - o tempo e o custo pelo círculo (a tabela);
    - a CD e o bônus de ataque são os de quem escreve.
- **"Crafting Magic Items" (pp. 206–207):**
  - o Arcanismo, para quem faz e quem ajuda, e a ferramenta da categoria (a tabela);
  - as magias que o item conjura, preparadas;
  - o tempo e o custo pela raridade, pela metade nos consumíveis que não sejam pergaminho;
  - os materiais: 75% de achar na cidade e 25% nos outros povoados, e sem eles espera-se 7 dias;
  - o item base (a arma, a armadura) é pago inteiro ou fabricado à parte.

As escolhas do usuário (05/12/2026):
- o projeto no personagem: o dono e o mestre marcam os dias de trabalho, com os ajudantes;
- o Host confere os requisitos, e o mestre pode liberar;
- a matéria-prima é paga ao começar, e cancelar não devolve;
- tudo do SRD: os itens comuns, a Potion of Healing, os Spell Scrolls e os itens mágicos, com a rolagem dos materiais.

## Decisão

- **Dados:** um importador novo, `import_crafting.py`, gera `crafting.json`:
  - as tabelas dos pergaminhos, dos itens mágicos e das ferramentas por categoria, com o texto das quatro seções e as citações conferidas;
  - os itens comuns que cada ferramenta faz: o "Craft" do `tools.json` resolvido para os ids. As regras por categoria ("Any Melee weapon (except …)", "Medium armor (except Hide)", "Ranged weapons (except …)") viram a lista dos itens; os focos e os símbolos sagrados viram as suas variantes.
- **Motor:**
  - `craftPlan`: o plano de uma escolha (o que entra no inventário, os dias, a matéria-prima, o preço do item base e os requisitos) ou o motivo de não dar;
  - `craftProblems`: o que falta para quem faz (uma das ferramentas na mochila, com proficiência) e para quem ajuda (só a proficiência); no pergaminho, o Arcanismo ou a proficiência, sem a ferramenta na mochila;
  - `scribedScroll`: a CD e o bônus de quem escreve;
  - `craftProgress`: cada dia rende por quem trabalha;
  - `scribed` na entrada do inventário: o pergaminho escrito usa a CD e o bônus dele ao ser lido.
- **Estado (protocolo 92; banco: a coluna `crafting` nos personagens):** `crafting` no personagem, com os projetos em andamento:
  - os dias feitos e o total, o que foi pago e os requisitos;
  - o `scribed` do pergaminho;
  - `override` quando o mestre liberou.
- **Host:**
  - `craft.start` (o dono e o mestre): confere os requisitos (`override`, só o mestre, libera também os materiais) e cobra a matéria-prima com troco. No item mágico, rola o d100 dos materiais no lugar: sem eles, nada é pago. `baseInstanceId` tira o item base da mochila, em vez de pagar;
  - `craft.work` (o dono e o mestre): confere quem faz e os ajudantes de novo (mais de um ajudante, só o mestre). Soma os dias × quem trabalha; no total, o item entra no inventário (o comum igual ganha quantidade);
  - `craft.cancel`: desiste, sem devolver.
- **Tela:**
  - a seção "Fabricação" no inventário: os projetos, com o progresso, os dias, o ajudante, trabalhar e desistir;
  - o "Novo projeto", com o plano calculado pelo motor no processo main (`compendium:craft-plan`);
  - a entrada `crafting` no chat.

## Alternativas descartadas

- **Só o mestre avança os dias:** o usuário preferiu que o dono marque o tempo de folga.
- **Pagar ao terminar:** o personagem poderia começar vários projetos sem ter o dinheiro.
- **Um relógio de dias da campanha:** os dias de trabalho não precisam ser seguidos (SRD), e o "Amanhecer" já marca os dias da mesa.

## Limites conhecidos

- **"Pelo menos 7 dias"** antes de procurar os materiais de novo não é contado: o chat avisa.
- **O que o mestre decide no SRD:** os itens que nenhuma ferramenta faz (o Shield, por exemplo) e a disponibilidade da matéria-prima dos itens comuns. O mestre libera, e o Host cobra metade do preço.
- **Os componentes materiais** do pergaminho ficam como lembrete na entrada; o Host não os procura na mochila.
- **O truque escrito** funciona no nível de quem lê, como os outros pergaminhos: o nível de quem escreveu não é guardado.
- **A magia preparada** é conferida em cada `craft.work`, não em cada dia do intervalo.
- **Os consumíveis mágicos:** o tempo pela metade é arredondado para cima (o SRD não diz).

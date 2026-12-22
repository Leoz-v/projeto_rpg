# 0278 — Animação escolhida para a magia

## Contexto

O mapa anima ataques e magias pelos dados que elas já têm (nota 0277). Uma magia homebrew pode pedir outro visual: um raio de gelo que causa dano de energia, uma flecha mágica ou nada.

## Decisão

`Spell` ganha o campo opcional `animation`, só visual, com três partes independentes:

- **`motion`** (Movimento): projétil, vários projéteis em curva, flecha, lâmina, só o impacto ou sem animação.
- **`look`** (Aparência de): imita o visual de um tipo de dano, seja qual for o dano real.
- **`color`** (Cor): `#rrggbb`.

O que ficar de fora segue o automático. O Host copia o campo para o `effect` do `spell_cast`, e cada tela desenha. "Sem animação" ainda mostra "Errou", "Crítico!" e os números. Numa área, um movimento que voa lança o projétil até o centro da esfera ou do cilindro, e "só o impacto" tira o que vem antes da explosão; a forma da área não muda.

O campo aparece no editor de conteúdo pelo formulário gerado do schema. O padrão `#rrggbb` vira um seletor de cor (`isColor` em `schema-form.ts`).

## Alternativas descartadas

- **Lista própria de aparências:** repetiria os tipos de dano, que já têm rótulo e visual.
- **Resolver a aparência na tela, pela magia do compêndio:** exigiria consultar o processo main a cada efeito e ligaria um registro antigo à versão atual da magia.
- **Imagens ou scripts por magia:** contra o princípio de conteúdo declarativo.

## Consequências

`PROTOCOL_VERSION` sobe para 251: todos na mesa precisam da mesma versão. O banco não muda, porque o campo é opcional. Um homebrew exportado com `animation` não entra em versões anteriores do app. Armas e itens seguem no automático; um pergaminho ou item que conjura a magia usa a animação dela.

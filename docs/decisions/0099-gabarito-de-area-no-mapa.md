# 0099 — Gabarito de área no mapa

## Contexto

Segundo PR da frente de áreas (notas 0092 e 0098). A área de cada magia e de cada sopro já está nos dados, e a geometria no motor. Faltava posicionar no mapa e o Host usar a área para propor os alvos. Escolhas do usuário: o gabarito é compartilhado, e só no mapa 2D por agora.

## Decisão

- **`templates` no estado da sessão** (como as propostas: todos veem, não vai para o banco). Cada gabarito tem:
  - a área e o ponto `at` em quadrados;
  - de quem parte (`fromTokenId`);
  - a origem: a parte da magia ou a ação do monstro;
  - os alvos propostos (`targets`);
  - se dura (`lasting`).
- **`template.place`:** o Host tira a área da origem (o `effect.area` do `spell_cast` ou a `area` da ação). O cliente não decide a forma. O Host calcula os alvos com o motor: tokens vivos com alguma célula dentro. A mesma origem posicionada de novo troca o gabarito.
- **Quando o gabarito sai:** o `spell.effect` e o `save.force` levam o `templateId`, e o gabarito sai depois de resolver se a magia é instantânea (e sempre, na ação do monstro). A Fog Cloud e a Web duram até alguém tirar (`template.remove`: quem pôs ou o mestre).
- **Na tela:**
  - O botão "Área no mapa" fica no formulário da parte da magia e na salvaguarda do monstro, no painel do mestre.
  - O mapa 2D entra no modo de posicionar: a prévia segue o mouse, com a Esfera na interseção mais próxima e o Cubo no canto da célula. O clique confirma e o Esc cancela.
  - Os alvos da área vêm marcados no formulário, e quem conjura ainda ajusta antes de rolar. No painel do mestre, o botão "Nos N da área" rola a salvaguarda neles.
  - Uma caixa no canto do mapa lista os gabaritos, com quantos estão dentro e o botão "Tirar".
- **Visibilidade:** um jogador vê o gabarito, mas em `targets` só os tokens que ele vê.

## Alternativas descartadas

- **O cliente mandar os alvos já calculados:** o Host é a autoridade; a tela calcula a prévia com o mesmo motor, mas os alvos propostos vêm do Host.
- **Guardar o gabarito na campanha:** as áreas que duram são da cena; ao reabrir, o mestre posiciona de novo. Fica como extensão, se a mesa pedir.
- **Tirar os alvos da lista à força:** a lista vem marcada, mas quem conjura desmarca (Sleep e Weird escolhem; o Sculpt Spells virá no 11c).

## Limites conhecidos

- Só o mapa 2D; no 3D, os alvos continuam à mão.
- Os alvos são calculados ao posicionar: quem se move depois não entra nem sai sozinho. Basta posicionar de novo.
- O Meteor Swarm e o Fire Storm (várias áreas) posicionam uma por vez.

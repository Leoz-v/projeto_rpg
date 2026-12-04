# 0126 — Blocos dentro das magias

## Contexto

O 21d fecha a frente de invocações e formas (nota 0119). Quatro magias do SRD trazem o bloco da criatura no próprio texto: Find Steed (Otherworldly Steed), Giant Insect, Summon Dragon (Draconic Spirit) e Animate Objects (Animated Object).

Esses blocos não são fixos:
- a CA, os PV e o dano crescem com o círculo;
- o bônus de ataque e a CD são os de quem conjura;
- cada um tem variantes: o tipo do corcel, a centopeia/aranha/vespa, o tipo do sopro, o tamanho do objeto.

Por isso não cabem no compêndio como monstros comuns.

Escolhas do usuário (04/12/2026):
- **o modelo de bloco fica na magia,** declarativo e curado no importador; o motor monta o bloco concreto ao invocar;
- **Animate Objects entra,** com o tamanho de cada objeto e o limite pelo modificador;
- **entram os extras:** Shared Resistances (Summon Dragon), Life Bond e o fim do corcel (Find Steed);
- **um PR só.**

## Decisão

- **Dados:** `block` na invocação da magia (`SpellBlockSchema`, no lugar das opções do compêndio), curado em `summons.py` com o texto do SRD:
  - os números que crescem (`base` mais `perLevel` por círculo acima de `fromLevel`): CA, PV, dados e bônus do dano;
  - os deslocamentos a partir de um círculo (o voo do corcel no 4º);
  - as ações com o ataque e a CD de quem conjura, `onlyIn` (as ações de uma variante), um uso por Descanso Longo e o Multiattack de metade do círculo;
  - as variantes, com o tipo, o tamanho, os PV, os deslocamentos somados, o tipo de dano, o dano próprio (o Slam de cada tamanho) e o peso;
  - `count` (um número, ou `ability_modifier` somando os pesos), `sharedResistance` e `lifeBond`.
- **Motor:** `spellBlockCreature` monta o `Creature` concreto.
  - O token guarda um id que leva os números: `spell_block:<magia>:<variante>:<círculo>:<ataque>:<CD>:<modificador>`.
  - `resolveCreature` monta o bloco de volta a partir da magia. O Host (`deps.creature`), o IPC do bloco e das ações e a visão leem o bloco como o de qualquer monstro, sem campo novo no token e sem migração.
  - A ficha continua derivada: o token aponta para o que montar, não para uma cópia.
- **Na conjuração:** o `spell_cast` leva na oferta o bloco (as variantes, a contagem, as Resistências, o Life Bond) e os números de quem conjurou no círculo usado.
- **No Host (`summon.place`):**
  - cada escolha traz a `variant`;
  - o Host confere a contagem, ou os pesos até o modificador (Animate Objects: Médio ou menor 1, Grande 2, Enorme 3);
  - com `sharedResistances`, `shared` é obrigatório, e quem conjura ganha a Resistência como efeito de magia ligado à Concentração;
  - todos somem a 0 PV e agem logo depois de quem conjurou; Giant Insect, Summon Dragon e Animate Objects terminam com a Concentração; o corcel é um só (conjurar de novo troca) e some quando quem conjurou morre.
  - **Life Bond:** quando o personagem recupera PV por uma parte de cura de magia de 1º círculo ou mais, a criatura com Life Bond dele a até 5 ft recupera o mesmo.
- **Tela:** a variante de cada criatura, o peso usado no Animate Objects e a Resistência do Summon Dragon na invocação. O bloco, as ações e o Multiattack aparecem como os de um monstro.
- **Protocolo:** `PROTOCOL_VERSION = 84`. Sem migração do banco.

## Alternativas descartadas

- **Um bloco fixo por círculo e variante no compêndio:** o ataque e a CD ficariam errados para quem tem outro atributo, e seriam dezenas de blocos.
- **Guardar o bloco montado inteiro no token:** duplica o que a magia já descreve, e a tela precisaria de outro caminho para exibi-lo.
- **Fórmulas em texto livre:** fugiria dos dados declarativos validados.

## Limites conhecidos

- **Os números de quem conjura** ficam os da conjuração: um atributo que muda depois não muda a criatura já invocada.
- **O tipo do sopro e a Resistência compartilhada** do Summon Dragon são escolhas separadas, como no SRD; o Host não confere se o tipo do sopro foi "escolhido ao conjurar".
- **Healing Touch e Fey Step** do corcel e a redução do deslocamento do Web Bolt ficam no texto, com o mestre.
- **A montaria** (montar, controlar, o corcel agir sozinho com quem conjurou Incapacitado) e **os 500 ft de comando** do Animate Objects ficam com a mesa.
- **O dano que sobra no objeto** a 0 PV (Animate Objects) fica com o mestre.
- **O Life Bond** só vale na cura pelas partes de magia (não na cura manual do mestre).

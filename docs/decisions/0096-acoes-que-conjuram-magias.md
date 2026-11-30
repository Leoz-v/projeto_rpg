# 0096 — Ações que conjuram magias

## Contexto

Quarto PR da frente de monstros da Fase 10 (nota 0092), primeira parte do 10d. Muitas ações de monstro só conjuram uma magia do compêndio: Frightful Presence (Fear), Divine Aid (Bless, Cure Wounds…), Misty Step, Beguile (Command), Charm, Magic of the Spider Queen. São 33 ações em 19 nomes. Até aqui, eram só texto. O mestre precisava achar a magia e rolar à mão. As magias do Spellcasting já eram conjuradas pelo bloco (nota 0067).

## Decisão

- **Campo `casts` na ação de texto** (como o `multiattack` e o `reaction`), com:
  - as magias, à escolha, cada uma com o círculo;
  - o atributo e a CD publicados;
  - uma nota em pt-BR para o que fica com a mesa (só em si mesmo, dura 24 horas).
  O importador lê o texto ("casts X, requiring…, using Charisma as the spellcasting ability (spell save DC 14)").
- **Sem atributo publicado** ("using the same spellcasting ability as Spellcasting"), o atributo, a CD e o bônus vêm do Spellcasting do bloco.
- **O motor lista essas magias em `monsterSpells`, presas à ação.** O `monster.cast` ganha `actionId`. A conjuração gasta o uso da ação (recarga, ação lendária com o limite por turno, usos por dia) pelo mesmo `spendMonsterUse`, e o chat diz "Por Frightful Presence".
- **O painel do bloco lista as magias da ação com o nome dela** e os usos dela.

## Alternativas descartadas

- **Pôr essas magias no Spellcasting:** perderia o limite da ação (a recarga do Slow do Stone Golem, a lendária do Beguile) e a CD própria (o Fear do dragão branco tem CD 14, sem Spellcasting).
- **Uma ação nova "usar a ação" que escolhe a magia:** o `monster.cast` já faz a conjuração inteira; só faltava saber de onde vem o uso.

## Limites conhecidos

- O Hellfire Spellcasting do Pit Fiend conjura duas magias com uma só recarga: fica pendente no backlog.
- As ressalvas ("só em si mesmo", a duração de 24 horas, a Mordida que não encerra o Charm Person) são notas para a mesa.
- Sem CD publicada nem Spellcasting no bloco, a CD sai do modificador do atributo sem proficiência. Só acontece em magias sem salvaguarda (Etherealness, Invisibility, Fog Cloud).

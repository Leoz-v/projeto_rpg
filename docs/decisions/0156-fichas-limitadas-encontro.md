# 0156 — Fichas limitadas e encontro Tidy

## Contexto

Fichas de personagens alheios e tokens sem permissão não devem expor dados privados do compêndio ou controles de mutação. O encontro deve acompanhar o combate autoritativo, não manter outra ordem local.

## Decisão

No gerenciador Tidy, abrir ficha completa para o mestre ou dono do personagem (NPC: dono do token ou mestre). Para os demais, mostrar nome e retrato já recebidos na visão filtrada, sem pedir bloco do monstro. Não abrir detecções imprecisas. Reavaliar permissões a cada atualização. O mestre abre o resumo de encontro pelo cabeçalho da mesa; antes do combate usa tokens vivos do mapa ativo, durante usa a ordem do Host. O painel nativo de combate é reaproveitado na aba Combate do próximo build Tidy. Não existe inventário de saque persistido no encontro.

## Consequências

Sem mudança de protocolo ou persistência. A ficha limitada é uma restrição de interface, não uma nova fronteira de segurança; a filtragem e as permissões do Host continuam autoritativas. Metadados do encontro são do compêndio e não simulam bônus de CA nem XP distribuído. Fichas de personagem continuam a usar o próprio modelo autoritativo.

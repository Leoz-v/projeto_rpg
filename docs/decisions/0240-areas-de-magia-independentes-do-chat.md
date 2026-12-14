# 0240 — Áreas de magia independentes do chat

## Contexto

A automação das áreas que duram (nota 0146) consultava o `spell_cast` original a cada salvaguarda. Limpar o histórico deixava o gabarito no mapa, mas desativava as salvaguardas e os efeitos da falha sem aviso.

## Decisão

- Ao colocar um gabarito duradouro de uma parte `save` com `zone`, o Host guarda em `spellZone` a identidade da conjuração e seus dados mecânicos já resolvidos (CD, partes, origem e Concentração). O gabarito é a autoridade para os novos gatilhos; a entrada do chat serve para identificar a origem.
- A consequência da salvaguarda guarda a mesma referência mecânica em `failure.spell.zone`, inclusive quando aguarda Resistência Lendária ou inspiração. Reações à salvaguarda usam esse contexto sem precisar da conjuração no histórico.
- Os dados mecânicos internos não chegam aos jogadores nos snapshots, patches de gabaritos ou entradas do chat. O protocolo sobe para 167. A forma JSON anterior continua aceita pelo schema; não há mudança de tabelas SQLite.
- As verificações existentes de Concentração e de uma salvaguarda por criatura, turno e gabarito continuam valendo. Remover o gabarito impede novos gatilhos.

## Alternativas descartadas

- Impedir a limpeza enquanto houver áreas ativas: deixa a interface de chat controlar a duração dos efeitos.
- Guardar mensagens de conjuração numa segunda lista de histórico: mantém a dependência do log e exige gerenciar entradas órfãs.
- Recalcular a magia pelo compêndio a cada turno: perde o contexto resolvido na conjuração, inclusive modificadores e círculo usado.

## Consequências

O histórico pode ser limpo sem interromper as áreas ativas. O estado dos gabaritos continua restrito à sessão; não introduz persistência de áreas entre sessões, duração automática nem identidade nova de Concentração. O registro de uma salvaguarda conserva seu contexto para decisões e reações posteriores.

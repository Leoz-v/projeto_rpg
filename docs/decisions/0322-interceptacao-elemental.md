# 0321 — Interceptação elemental do Studio

O programa reúne resistência, recálculo e dano adicional. Para compilar,
as três etapas precisam concordar sobre elemento, custo, duração e alvo.
A projeção antiga de resistência manual pode ser substituída quando suas
opções correspondem exatamente ao programa. Isso evita aplicar a proteção
duas vezes. O leitor aceita tanto a revisão original do contrato v1 quanto
a revisão que inclui o novo perfil de magia.

O jogador escolhe o tipo na proposta pendente. O Host usa os componentes
registrados pelo motor, que já refletem as reduções roladas. Em um componente
vulnerável, desfaz o dobro, reduz à metade com arredondamento para baixo e
refaz o dobro. Uma resistência existente continua valendo uma só vez. Os
outros tipos e a diferença entre o total e a soma das partes são preservados.

O Host registra a Reação, o custo e dois efeitos no mesmo passo (protocolo
272). A resistência termina no início do próximo turno de quem conjurou.
A carga guarda o tipo e os dados até o fim desse turno. Um acerto corpo a
corpo, com arma ou magia, usa a carga uma vez e segue as regras de crítico.
Ataques à distância, erros e golpes desviados para duplicatas preservam a
carga. Sem iniciativa, a mesa resolve o efeito manualmente.

O teste de rede em `e2e/compendium-studio.spec.ts` instala o pacote sintético
Signal Elements. O jogador escolhe fogo e um espaço de segundo círculo no
dano misto. O mestre vê o total corrigido antes de aplicar o dano e o
jogador recebe a carga de 2d6.

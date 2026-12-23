# 0323 — Interrupção de uma rolagem bem-sucedida

O Studio descreve duas etapas vinculadas. O compilador confere o evento de
sucesso, os três tipos de rolagem, a regra do menor d20, o alvo opcional e
a duração. A mesa só automatiza o conjunto completo. O nome da magia não
seleciona uma regra. Os pacotes das duas revisões anteriores do contrato
continuam válidos.

## Como usar

Em combate, escolha a reação no acerto ou na salvaguarda bem-sucedida no
chat. Quem controla o personagem pode escolher outra criatura para receber
Vantagem, inclusive o próprio conjurador se ele não fez a rolagem. O Host
exige iniciativa, visão e alcance de 60 ft para a origem e o beneficiário.
Também rejeita rolagens secretas para quem não pode vê-las, eventos de outro
turno, propostas encerradas e novas tentativas sobre o mesmo resultado.

Em testes avulsos de atributo, perícia, ferramenta ou salvaguarda, a ficha
não registra uma CD. O mestre informa a CD no chat e aciona a reação pela
ficha. O Host verifica que o total original alcançou a CD e mostra o novo
resultado. A mesa decide as consequências do teste avulso.

## Resolução

O Host rola um único d20 e aplica a diferença entre o menor valor e o
natural original. Assim preserva os modificadores e dados adicionais já
rolados. Um ataque que passa a errar perde a proposta de dano. Quando um
crítico vira acerto comum, o Host conserva a primeira metade de cada grupo
simples de dados e o bônus fixo. Para grupos especiais que não permitem
separar o dano do crítico, remove a proposta e avisa o mestre para arbitrar
o dano. Efeitos de acerto já aplicados exigem revisão do mestre.

A mudança de salvaguarda passa pelo fluxo nativo de consequências e
Resistência Lendária, apenas para o alvo escolhido. A Vantagem vale uma
vez em ataques, testes de ficha ou bloco, e salvaguardas da mesa. A
duração de um minuto usa dez rodadas. Fora de combate a resolução é manual.

O protocolo 274 inclui a posição do turno e o vínculo ao evento. O cenário
em `e2e/compendium-studio.spec.ts` instala a magia sintética Signal Shift,
interrompe um teste de NPC e verifica o consumo no teste do jogador.

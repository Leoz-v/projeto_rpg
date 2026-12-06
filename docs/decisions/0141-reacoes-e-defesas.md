# 0141 — Reações e defesas

## Contexto

O segundo grupo do 23g (ataque e defesa) juntava três máquinas diferentes e foi dividido em três PRs ao começar:
- **23g2a, reações e defesas:** esta nota;
- **23g2b, modificadores:** Ray of Enfeeblement, Faerie Fire, Protection from Evil and Good, Freedom of Movement, Holy Aura, Hunter's Mark;
- **23g2c, tamanho e arma:** Enlarge/Reduce, True Strike.

O que o SRD 5.2.1 diz das magias deste PR:
- **Shield:** Reação ao ser atingido por uma rolagem de ataque. +5 na CA até o início do próximo turno, inclusive contra o ataque que disparou, e nenhum dano de Magic Missile. O Shield dos monstros (Protective Magic) já valia pela reação do bloco (nota 0095); o do personagem era só o bônus, e o mestre desfazia o acerto à mão.
- **Mirror Image:** três duplicatas. A cada acerto, um d6 por duplicata que resta; com 3 ou mais em algum, uma duplicata é atingida e destruída. Não engana quem está Cego ou tem Blindsight ou Truesight.
- **Sanctuary:** quem mira a criatura protegida com uma rolagem de ataque ou uma magia de dano faz uma salvaguarda de SAB; na falha, escolhe outro alvo ou perde o ataque. Não protege de áreas. Acaba se a criatura protegida atacar, conjurar ou causar dano.

## Decisão

- **Motor:**
  - os efeitos `mirror_image` (3.78) e `sanctuary` (3.79);
  - `reaction` no bônus de magia: `recheckAttack` e as magias de `negates`;
  - `mirrorImageDiverts` e `mirrorImageIgnored`.

  Os dois efeitos novos valem também nos efeitos de um token.
- **Dados:** o Shield ganha a `reaction` com o Magic Missile; o Mirror Image e o Sanctuary ganham o `buff`. As entradas saem do backlog; o fim do Sanctuary pelo dano fora de ataque e magia fica com o mestre.
- **Host (protocolo 98, sem migração):**
  - **O Shield do personagem:** `spell.cast` com `trigger.entryId`, por botão no ataque que o acertou ou no Magic Missile com dano nele.
    - Antes de gastar o espaço, o Host confere o alvo, que a rolagem não foi mudada e a Reação livre.
    - Depois, põe o +5 e confere o ataque com a CA nova, ou tira o dano do Magic Missile.
    - Registra a entrada nova `spell_reaction`, que também conta como mudança da rolagem para as outras reações.
  - **O Mirror Image** vale em todos os acertos contra o alvo: arma, monstro, magia e item. O acerto desviado vira erro sem dano, e o efeito guarda as duplicatas que restam.
  - **O Sanctuary:**
    - a CD de quem conjurou entra no efeito ao aplicar;
    - antes do `attack.make`, ou de uma magia de dano sem área, o Host rola a salvaguarda de quem ataca. Na falha, o ataque não acontece, ou o alvo sai da magia;
    - quem está protegido e ataca ou conjura perde o efeito.
- **Tela:**
  - o botão "Shield (personagem, círculo)" nas entradas que acertaram o personagem;
  - a entrada da reação;
  - a descrição legível dos efeitos novos (e dos das notas 0139 e 0140) na ficha.

## Alternativas descartadas

- **O Shield do personagem como reação da ficha** (como a Cutting Words): seria preciso duplicar o gasto do espaço e a escolha do círculo que a conjuração já faz.
- **Rolar os d6 do Mirror Image antes do ataque:** só o acerto pede os dados; rolá-los sempre deixaria o log confuso.
- **Recusar o ataque no Sanctuary com erro:** a salvaguarda fica registrada no chat, e quem ataca escolhe outro alvo, como na regra.

## Limites conhecidos

- **O fim do Sanctuary** quando a criatura protegida causa dano sem atacar nem conjurar fica com o mestre (parte no backlog).
- **Com Resistência Lendária**, a falha de quem ataca o protegido espera o mestre; o ataque não acontece, e o mestre ataca de novo se a resistência for usada.
- **O acerto desviado pelo Mirror Image** que dispararia um efeito no erro (a maestria Graze) fica com a mesa.
- **O Shield fora do mapa ativo:** quem conjura precisa estar no mapa ativo.

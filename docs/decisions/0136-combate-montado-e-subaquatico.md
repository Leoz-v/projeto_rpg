# 0136 — Combate montado e subaquático

## Contexto

O 23f é a sexta parte do resto do SRD (nota 0131). O "Playing the Game" (pp. 15–16) traz:
- **"Mounted Combat":**
  - a montaria é uma criatura disposta, pelo menos um tamanho maior;
  - montar ou desmontar, a até 5 ft, custa metade do Deslocamento;
  - a montaria controlada (treinada) passa para a iniciativa de quem monta, anda como ele manda e só faz Dash, Disengage ou Dodge;
  - a independente fica na iniciativa dela e age como quer;
  - cair: DES CD 10 quando um efeito vai mover a montaria contra a vontade, ou quando quem monta ou a montaria fica Caído; na falha, cai Caído a até 5 ft.
- **"Underwater Combat":**
  - corpo a corpo com arma, Desvantagem para quem não tem deslocamento de natação, a menos que a arma cause dano Perfurante;
  - à distância com arma, erra além do alcance normal e tem Desvantagem dentro dele;
  - tudo debaixo d'água resiste a fogo.

As escolhas do usuário (05/12/2026):
- dois PRs: o 23f1 (este) e o 23f2 (as maldições dos monstros e as 3 entradas de monstro do backlog);
- a montaria liga os tokens;
- debaixo d'água é uma marca no token;
- as maldições dos monstros ficam como estado no personagem (23f2).

## Decisão

- **Motor:** `mountProblem` (o tamanho), `mountMovementCost` (metade do Deslocamento), `MOUNT_FALL_DC`, `underwaterAttack` (a Desvantagem ou o erro da arma) e `UNDERWATER_RESISTANCE`.
- **Estado (protocolo 93; banco: as colunas `mounted` e `underwater` nos tokens):** no token,
  - `mounted`: a montaria e se é controlada;
  - `underwater`: se está debaixo d'água.
- **Host:**
  - `token.mount` (o mestre, ou quem controla os dois tokens):
    - confere o tamanho, os 5 ft e que ninguém está montado;
    - põe quem monta no meio da montaria;
    - com combate, a controlada passa a agir logo depois de quem monta, na mesma iniciativa (`follows`, como as invocações).

    O custo e as ações da montaria vão na entrada `mount`.
  - `token.dismount`: solta (o token fica onde está; quem controla o move);
  - **no movimento**, quem monta e a montaria andam juntos. Quem monta uma independente não anda sozinho (o mestre pode);
  - **depois de cada mudança:**
    - a montaria que saiu da mesa larga quem monta;
    - quando quem monta ou a montaria acaba de ficar Caído, o Host rola a DES CD 10. Na falha, desmonta, fica Caído, e a entrada lembra de pôr o token a até 5 ft;
  - `token.underwater` (só o mestre) marca os tokens:
    - no ataque com arma de quem está submerso, a Desvantagem e o erro além do alcance normal entram nas circunstâncias. Na ação do monstro "corpo a corpo ou à distância", vale a distância até o alvo;
    - no dano a quem está submerso, a Resistência a fogo, com a fonte "Debaixo d'água".
- **Tela:**
  - na HUD do token: montar (as criaturas maiores a até 5 ft, controlada ou não), desmontar, de quem é montaria, e "Debaixo d'água" (o mestre);
  - a entrada `mount` no chat.

## Alternativas descartadas

- **Só lembretes:** o mestre moveria os dois tokens e rolaria a queda de cabeça.
- **Debaixo d'água no mapa inteiro:** não serve para uma luta na superfície e no fundo ao mesmo tempo.
- **Um gancho em cada caminho que derruba** (condição, maestria Topple, magias): o Host compara o estado antes e depois, como na possessão (nota 0133).

## Limites conhecidos

- **O custo de montar** e as ações da montaria controlada ficam como lembrete: o Host não conta o movimento do turno.
- **O efeito que move a montaria contra a vontade** (Push, empurrões) não pede a salvaguarda sozinho: o mestre rola.
- **Quem cai** fica no lugar; quem controla o token o põe a até 5 ft.
- **Disposta, com a anatomia e treinada:** o mestre confere.
- **A marca de debaixo d'água** não aparece no mapa, só na HUD.
- **Os ataques de magia** não mudam debaixo d'água: o SRD fala só das armas.

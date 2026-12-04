# 0128 — Armadilhas

## Contexto

O 22b é a segunda parte do conteúdo fora da importação (nota 0127). O SRD traz 8 armadilhas de exemplo (pp. 199–201), cada uma com:
- a classificação (incômoda ou mortal, por faixa de nível);
- o gatilho e a duração;
- o efeito (salvaguarda, dano, condição, área);
- como detectar e desarmar;
- a escala para as faixas de nível acima da base.

Escolha do usuário (04/12/2026): **as armadilhas ficam no painel do mestre e também escondidas no mapa,** disparando sozinhas quando um token entra.

## Decisão

- **Dados:** um importador novo, `import_traps.py`, gera `traps.json`.
  - O texto vem do PDF: a classificação, o gatilho, a duração e a descrição até o parágrafo da escala.
  - A mecânica é curada no script, com citações conferidas no texto: `TrapSchema`, com `effect` (salvaguarda, dano, `hits` para o dano que entra várias vezes, `onSuccess`, condições, `failNote`, área), `tiers` (CD, dano ou área por faixa), `targets` (`creature` ou `area`), `size`, `resets` e `notice`.
- **Motor:** `trapEffect(trap, tier)` aplica a faixa ao efeito; `traps` entra no compêndio.
- **No Host:**
  - **`trap.trigger`** (o mestre): a armadilha nos tokens marcados, na faixa escolhida. Com salvaguarda, as mesmas `save_roll` das outras salvaguardas: as condições entram na falha, e a Resistência Lendária espera. Sem salvaguarda (os fossos), o dano vira proposta. Os dardos rolam o 1d3 uma vez.
  - **Escondidas:** `trap.place`, `trap.arm` e `trap.remove` (o mestre) guardam a armadilha no mapa, num quadrado de células.
    - Depois de um `token.move` com a colisão (o jogador, ou o mestre andando), a armadilha armada em que o token entrou dispara nele, ou em todos no quadrado (o teto que desaba).
    - A que não volta a valer fica desarmada.
    - A pedra que rola só avisa (`notice`): o mestre conduz pelo painel.
    - O mestre arrastando um token reposiciona sem disparar.
  - **Visibilidade:** o estado dos jogadores chega sempre com `traps` vazio, e os patches das armadilhas não vão para eles. A entrada `trap_triggered` é pública: a armadilha disparada se revela.
- **Tela:**
  - a seção "Armadilhas" no painel do mestre: a armadilha, a faixa de nível, o resumo, o texto, os alvos, "Disparar nos marcados", "Esconder no mapa" e a lista das escondidas (armar, desarmar, tirar);
  - no mapa, o quadrado de cada armadilha escondida, só para o mestre (apagado quando desarmada);
  - a entrada `trap_triggered` no chat.
- **Banco:** a coluna `traps` nos mapas (migração nova). **Protocolo:** `PROTOCOL_VERSION = 86`.

## Alternativas descartadas

- **Só o painel:** a armadilha escondida que dispara sozinha foi a escolha do usuário.
- **A armadilha como token oculto:** misturaria criaturas e objetos de cenário, e o token oculto ainda conta para a visão e o combate.
- **Disparar ao passar por cima, no meio do caminho:** o Host recebe só o destino do movimento; ele confere onde o token parou.

## Limites conhecidos

- **O gatilho é o destino do movimento:** passar por cima sem parar na armadilha não dispara.
- **A estátua e os dardos** voltam a valer logo (não esperam o início do próximo turno), e os dardos não param sozinhos depois do terceiro disparo: o mestre desarma.
- **A área da estátua** (o cone) e os outros alvos dos dardos ficam com o mestre, que dispara pelo painel nos que estiverem nela.
- **A pedra que rola** (iniciativa, os 60 ft por turno) fica com o mestre.
- **Detectar e desarmar** ficam no texto, com as CDs à vista do mestre.
- **Enorme ou maior passa sozinho na rede,** e o terreno difícil do entulho, ficam com o mestre (notas da falha).

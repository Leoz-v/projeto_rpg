# 0087 — Usos depois da própria falha

## Contexto

Parte 6b da Fase 9 (nota 0086): Indomitable (Guerreiro 9), Stroke of Luck (Ladino 20) e Dark One's Own Luck (Fiend Patron 6) são usados depois de ver uma rolagem própria que falhou. Os usos já eram contados (efeito `resource`, nota 0052), mas a mesa aplicava à mão. O fluxo da Bardic Inspiration (notas 0079 e 0080) já faz a falha esperar o jogador, mas só sabia somar um dado.

## Decisão

Escolhas do usuário:

- **O 20 do Stroke of Luck é só o valor:** o d20 passa a valer 20 no total, sem os efeitos do 20 natural. O ataque acerta (a CA permitindo), mas não é crítico; a Salvaguarda contra a Morte conta um sucesso e não recupera 1 PV.
- **Um recurso por rolagem:** a falha espera uma decisão (o dado guardado ou um uso próprio), e depois dela vale o resultado.

No modelo:

- `self_inspiration` (`docs/effects-spec.md` 3.33) ganha `use`: `die` (o de antes, padrão), `reroll` (o d20 de novo no mesmo modo, com os outros modificadores e o `bonus`; a nova rolagem vale) e `twenty`. O motor aplica os três (`applyOwnUse`) e sabe o que cada um consegue mudar (`inspirationUseless` com o uso): o 1 natural do ataque e da Salvaguarda contra a Morte só se salva mudando o d20.
- A sessão passou a ter um caminho só para o dado guardado e os usos próprios (`take`), nos três fluxos: a rolagem da ficha, o ataque que espera e a salvaguarda que espera. O ataque e a Salvaguarda contra a Morte com 1 natural agora esperam quando há um uso que muda o d20; aceita, a Salvaguarda contra a Morte com 1 natural conta duas falhas, como antes.
- O ataque que espera guarda o modo do d20 (para rolar de novo). O `inspiration_roll` leva `effect` (`reroll` ou `twenty`).
- Curadoria: Indomitable (`reroll`, bônus do nível de Guerreiro, só salvaguardas), Stroke of Luck (`twenty`, testes, ataques e salvaguardas) e Dark One's Own Luck (1d10 em testes e salvaguardas). Backlog: 704.
- Na tela, os botões dizem o que fazem ("rolar de novo, +9", "vira 20") e só aparecem quando o uso muda o resultado.

## Alternativas descartadas

- **Um efeito novo para cada tipo:** o fluxo (quando esperar, quem decide, o gasto, o registro) é o mesmo; só muda a conta.
- **O 20 do Stroke of Luck como 20 natural:** o usuário pesquisou e preferiu a leitura do valor só.
- **Encadear recursos na mesma rolagem:** cada falha poderia parar a mesa mais vezes; o jogador escolhe o melhor.

## Limites conhecidos

- O `reroll` não refaz os passos do d20 original (o Lucky do Halfling não rola de novo o 1 da nova rolagem).
- Os usos valem no fluxo da inspiração: salvaguardas públicas contra tokens visíveis e ataques públicos de personagem; as rolagens secretas não esperam (nota 0079).
- O "ver a rolagem, mas antes dos efeitos" do Dark One's Own Luck é o mesmo do dado guardado: só depois de uma falha.

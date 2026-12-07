# 0145 — Salvaguardas em etapas

## Contexto

Segundo PR do 23g3 (nota 0144): as etapas. Algumas magias e ações de monstro do SRD 5.2.1 não acabam no primeiro sucesso da salvaguarda repetida. Elas contam sucessos e falhas, e a última falha troca a condição por outra pior:
- **Três de um tipo:**
  - **Flesh to Stone:** Impedido; três falhas, Petrificado pela duração.
  - **O raio Indigo do Prismatic Spray:** Impedido; repete com Constituição, e três falhas dão Petrificado.
  - **Contagion:** Envenenado; três falhas, a magia dura 7 dias.
- **A segunda falha:**
  - **Sleep:** Incapacitado; Inconsciente; acaba com dano.
  - **Os olhares e o sopro que petrificam:** Basilisk, Medusa e Gorgon; Impedido, depois Petrificado.
  - **O sopro de sono do dragão de latão:** Incapacitado, depois Inconsciente; acaba com dano.
  - **O sopro paralisante do dragão de prata:** Incapacitado, depois Paralisado, que segue repetindo.

Antes, a 23g3a deixava a segunda falha e a contagem com o mestre. Os sopros de latão tinham as duas condições na falha, um erro do importador. A Sleep era só texto.

## Decisão

Escolhas do usuário (07/12/2026):
- a condição final fica até o mestre tirar, e a duração dela (24 horas, 1 minuto) fica no texto;
- na Sleep, quem é imune à Exaustão passa sozinho;
- no Contagion, quem conjura escolhe o atributo, como no Bestow Curse.

- **Motor:**
  - **O schema da etapa:** `RepeatStageSchema` (`need` 1 a 3, `becomes`, `then`: `end` ou `repeat`, `endsOnDamage`).
  - **Nas magias:** a etapa vai no `repeat` da parte `save` (`stage`), que ganha também `ability`, um atributo diferente do da parte (o raio Indigo).
  - **Nas ações de monstro:** a etapa vai em `imposes[]` (`stage`).
  - **Na parte `save`:** entra `autoSuccessIfImmune`, para quem é imune a uma condição passar sozinho (a Sleep, com a Exaustão).
- **Dados:**
  - **Magias:**
    - **Flesh to Stone, Contagion e o raio Indigo** ganham a etapa.
    - **O Contagion** ganha um alvo e as seis opções de Desvantagem nas salvaguardas de um atributo.
    - **O raio Violet** fica Cego até o início do próximo turno de quem conjurou. O teleporte na falha fica com o mestre.
    - **A Sleep** ganha a resolução e sai do backlog.
  - **O importador de monstros** lê o "Second Failure":
    - a condição da primeira falha deixa de acabar sozinha e repete a salvaguarda no fim do próximo turno;
    - a segunda falha a troca pela final;
    - o "repeats the save at the end of each of its turns" vira `then: "repeat"`;
    - o "ends for the target if it takes damage" vira `endsOnDamage`.

    Com isso, os sopros de latão perdem o Inconsciente da primeira falha, e as três entradas `second_failure` saem do backlog.
- **Host (protocolo 102, sem migração):**
  - **A contagem:** `stage` no registro da salvaguarda repetida, com `successes` e `failures`.
  - **No sucesso:** com etapas, conta, e só o `need`-ésimo encerra o efeito, como na nota 0144.
  - **Na falha:** conta. A `need`-ésima tira as condições que vieram da salvaguarda (e as que dependem delas) e põe as de `becomes`, com o mesmo vínculo (a magia, a falha original, quem impôs). Depois:
    - a repetida acaba;
    - ou segue sem etapas, com `then: "repeat"`.

    Sem `becomes` (Contagion), as condições ficam e a repetida acaba.
  - **`endsOnDamage`:** marca as condições da primeira falha e as da etapa final para acabarem com dano, pelo mecanismo do Turn Undead (nota 0082).
  - **A Resistência Lendária e a inspiração** que esperam valem para o sucesso e para a falha.
  - **A reação que muda o resultado depois:**
    - **De falha para sucesso:** desconta a falha e vale o sucesso.
    - **De sucesso para falha:** desconta o sucesso e vale a falha.
  - **O chat:** a rolagem mostra a contagem ("1 sucesso, 2 falhas de 3").
- **Tela:** a etiqueta da salvaguarda repetida mostra a contagem e a condição final ("1/3 sucessos, 2/3 falhas → Petrificado"; "na falha: Petrificado").

## Alternativas descartadas

- **Uma condição nova "em etapas" na ficha:** o registro da repetida (nota 0144) já tinha o vínculo, a CD e o momento; a contagem é um campo a mais nele.
- **Contar a duração final em rodadas:** só cobre o "1 minuto"; as 24 horas e os 10 minutos ficariam com o mestre de qualquer jeito.
- **Desfazer a etapa final pela reação:** voltar do Petrificado para o Impedido com a contagem exigia guardar o estado anterior. É raro, e fica com o mestre, com nota.

## Limites conhecidos

- **O Petrificado permanente** do Flesh to Stone com a Concentração mantida até o fim fica com o mestre: a condição cai junto com a Concentração.
- **As durações da condição final** ficam no texto, e o mestre tira a condição:
  - as 24 horas da Cockatrice;
  - o 1 ou os 10 minutos do sopro de latão;
  - os 7 dias do Contagion.
- **Ficam com o mestre:**
  - "Constructs automatically succeed" (Flesh to Stone);
  - o elfo que não dorme e o "sacudir para acordar" da Sleep (o mestre tira a condição);
  - o Envenenado do Contagion que resiste a ser curado;
  - o "succeeds automatically after 1 minute" do sopro de prata;
  - o reflexo no Cone do Basilisk e da Medusa;
  - o teleporte do raio Violet.
- **A mordida da Cockatrice:** a salvaguarda que vem do acerto de um ataque de monstro não tem estrutura nos dados.
- **A Prismatic Wall** segue com o mestre.
- **A reação que muda o resultado:**
  - a falha que já levou à etapa final, desfeita por ela, fica com o mestre;
  - o sucesso que já encerrou o efeito, virado em falha por ela, também.

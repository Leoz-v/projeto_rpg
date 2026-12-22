# 0279 – Proficiência explícita de salvaguardas de NPC

## Contexto

A Quadrone distingue proficiência da salvaguarda. O bloco SRD do VTT contém totais publicados, que não provam a presença de proficiência.

## Decisão

O bloco aceita `saveProficiencies` opcional por atributo: verdadeiro, falso ou não informado. Não se infere proficiência dos totais legados. O mestre configura a declaração no rascunho; o indicador visual só marca proficiência conhecida. Um total publicado (inclusive zero) prevalece; sem ele, o motor calcula modificador mais proficiência de ND quando declarada. A rolagem e a prévia do Host usam a mesma conta, discriminando as parcelas quando calculadas.

As formas preservam as salvaguardas da fonte correta, inclusive seu ND original. Na ficha derivada de personagem, uma forma só declara proficiência se a fonte a declarar; um total publicado isoladamente não concede proficiência.

## Consequências

O protocolo passa a 252 por aceitar o campo nos blocos sincronizados. Definições legadas e bancos existentes continuam válidos, sem migração ou alteração dos totais.

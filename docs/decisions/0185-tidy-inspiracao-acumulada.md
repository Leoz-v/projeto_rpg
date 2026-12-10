# 0185 — Inspiração acumulada na ficha Tidy

## Contexto
O editor Homebrew do Tidy upstream permite escolher uma característica com usos como fonte de inspiração acumulada. Não é uma regra de múltiplas Inspirações Heroicas nem uma pilha de dados de bardo.

## Decisão
A mesa pode habilitar o contador e restringir seu gerenciamento ao mestre. O dono autorizado ou mestre escolhe um recurso derivado com máximo positivo; a fonte é persistida na campanha, sem alterar os usos. O host valida dono, modo, fonte e saldo esperado; o ajuste reaproveita a operação existente de recursos. A desativação conserva as fontes; remover o personagem elimina sua entrada. A fonte ausente ou que deixou de existir não concede usos.

## Alternativas descartadas
Não se cria um estoque de inspiração separado, nem se edita o valor derivado; isso duplicaria estado e inventaria uma regra diferente do upstream.

## Consequências
Protocolo 132 e migração de campanha com valor nulo para campanhas anteriores. A ficha exibe o contador adicional sem mudar os usos de Inspiração Heroica ou de Bardo. A configuração não restringe os usos normais de características já autorizados pelas regras.

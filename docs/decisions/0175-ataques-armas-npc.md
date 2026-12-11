# 0175 — Ataques de armas de NPC

## Contexto
O bloco publica ataques e bônus prontos, mas não informa proficiência com armas adquiridas. Não se deve reescrever o bloco ou fingir que uma arma nova já faz parte dele.

## Decisão
Protocolo 124. Derivar ações de armas comuns corpo a corpo a partir de instâncias equipadas e do atributo do NPC. Proficiência por ND só quando o mestre autoriza a instância. Alcance, Acuidade, Versátil e Pesada considerados; usar o executor de ataque existente, sem gastar ações limitadas do bloco. Ações de inventário novas são validadas antes de Sanctuary. Não persistir ataques derivados; manter autorização junto ao inventário JSON e descartá-la quando sai da raiz.

## Consequências
Atualizar clientes. Arremesso, munição, arma mágica, maestria, controle de mãos e economia de ações ainda exigem suporte adicional ou adjudicação. Não substitui ataques do bloco, não automatiza armadura.

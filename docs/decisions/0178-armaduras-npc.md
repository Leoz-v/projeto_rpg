# 0178 — Armaduras de NPC

## Contexto
A CA publicada pode incluir armadura natural, armadura vestida, escudo e outros bônus. Não há decomposição confiável para somar equipamento novo.

## Decisão
Protocolo 126. Mestre escolhe explicitamente substituir toda a CA do bloco com uma armadura e um escudo equipados da raiz (ambos opcionais). Ausência da seleção mantém o bloco. Fórmulas do catálogo, incluindo limite de DES, armaduras e escudos mágicos simples e Armor of Resistance. Aplicar efeitos ativos de acessórios e magia depois da fórmula. Remoção/desativação descarta seleção, preservando modo de substituição. Estado persistido no JSON existente.

## Consequências
Sem automatizar treinamento, mãos livres, penalidades de deslocamento e Furtividade; apresentar lembretes. Não preservar armadura natural ou bônus embutidos no modo substituição; mestre decide se é apropriado. Armaduras especiais, maldições e reações ficam fora do escopo. Atualizar clientes.

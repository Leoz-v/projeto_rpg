# 0282 – Diário paginado de NPC

## Contexto

O diário da Quadrone usa páginas tituladas e ordenáveis. O VTT já possui um leitor/editor React de páginas de personagem, mas o NPC tinha apenas um texto.

## Decisão

Reutilizar o mesmo componente com operações de Host dirigidas ao token. O diário tem criação, edição, duplicação, exclusão, busca, seleção, ordenação por arraste ou botões e revisão por página. A edição pelo mestre/dono é independente do bloqueio do bloco. Notas privadas nunca saem da projeção autorizada; páginas explicitamente compartilhadas chegam apenas a espectadores com detecção precisa, em ordem projetada. A ordem integral é validada contra a vista anterior antes de gravar.

## Consequências

Protocolo 254 e migração do JSON do diário: texto anterior não vazio vira uma única página privada com a revisão preservada e data desconhecida. Rascunhos ou anotações locais antigas podem ser importados explicitamente como novas páginas privadas, sem apagar os originais. Não há duplicação de editores nem compartilhamento automático.

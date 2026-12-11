# 0180 — Conjuração e cargas de NPC

## Decisão
Protocolo 128. Conjurar por itens de catálogo sem base, variante ou pré-requisito especial de sintonização pelo mesmo `spell_cast` de monstro. Validar posse, revisão, estado, equipamento, sintonização, custo e círculo; não gastar usos do bloco. Atribuir CD/ataque fixos do item ou números do Spellcasting, senão modificador zero e proficiência pelo ND. Concentração e Sanctuary seguem o fluxo existente. Itens consumíveis sem cargas gastam unidade. Reaproveitar `availableCharges`, `lastChargeOutcome` e dados de recuperação do catálogo; corrigir cargas pelo mestre e recuperar no amanhecer, na raiz. Correções e recuperação de NPC usam registros privados do mestre e dono do token para preservar estoque privado.

## Limitações
Pergaminhos, itens de variante/base e sintonização restrita, ações especiais/reação, recuperação em recipientes e propriedades não representadas no catálogo continuam fora do escopo. Magias só de texto exigem mestre; sem orçamento de ações. Atualizar clientes; persistência existente.

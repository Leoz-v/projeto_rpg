# 0174 — Cura e acessórios de NPC

## Contexto
O equipamento textual do bloco pode já incluir bônus de CA. NPCs não possuem ficha de personagem para resolver todas as partes de itens.

## Decisão
Protocolo 123. Permitir autocura consumível simples com o mesmo executor de cura, inclusive em combate, sem modelar custo de ação adicional. Para acessórios mágicos compatíveis, exigir autorização explícita por instância do mestre, ativação do item e não acumular cópias da mesma definição. Aplicar somente CA e defesas de dano na resolução do Host, sem alterar o bloco ou copiar efeitos persistentes para spellEffects. Aprovações são gravadas no JSON existente, sem migração adicional. O catálogo publica capacidades por variante e busca exata por id para a UI.

## Consequências
Clientes devem atualizar. A CA exibida no bloco continua a original; o Host usa os valores efetivos na resolução. Ataques, salvaguardas, troca de armadura, outras partes de uso de item, cargas e conjuração de NPCs não são automatizados nesta etapa. O mestre acompanha o custo de ação. A autorização é apenas para equipamento adicional, não para duplicar bônus do bloco.

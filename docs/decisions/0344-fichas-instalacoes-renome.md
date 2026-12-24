# 0344 — Fichas de instalações e de renome nativas

## Contexto

Tidy Quadrone possui fichas de item Facility e Renown (revisão `37992034572c9e3fad13cd12cd8905af092f7b5c`: `src/sheets/quadrone/item/FacilitySheet.svelte`, `RenownSheet.svelte`). No VTT, esses conceitos já têm registros do Host, mas não eram abertos nas fichas de item.

## Decisão

A instalação existente e o modelo reutilizável do catálogo abrem a ficha React Quadrone com os dados próprios de cada registro. A instalação mostra o tipo e tamanho reais, pessoal, custo, dias de obra, ordem e a cópia do modelo quando presente. O proprietário pode atribuir/cancelar ordens; o mestre edita nome, pessoal, estado e notas pelo mesmo contrato de revisão do bastião, independentemente do modo de edição da ficha do personagem. A edição da regra do catálogo conserva os requisitos, custos, duração, ordem e recompensa declarados. As instalações adquiridas não são alteradas pelo modelo editado.

O valor de renome na lista da facção abre uma ficha para o membro efetivamente recebido pela visão filtrada. Mostra a patente, o valor registrado (inclusive zero) e a facção; somente o mestre altera patente/renome, pela atualização revisionada da facção. Não se cria um item de inventário ou modificador de renome. Abas sem representação nativa (efeitos e progressão) são omitidas dessas fichas.

## Alternativas descartadas

Não guardar outra cópia de instalação ou renome como Item. O VTT registra ajudantes e defensores como quantidades, não documentos de ocupantes individuais; não inferir listas, limites de quadrados, recursos, receitas de fabricação, benefícios ou modificadores de renome inexistentes. O tamanho usa os três valores nativos, sem conversão inventada em quadrados. A arte/descrição independentes de modelos e de membros não existem no contrato atual; a descrição de renome é a da facção e as notas da instalação são do registro.

## Consequências

Sem alteração de protocolo ou persistência. As operações continuam sob as permissões e validações existentes do Host. A arte importada do Compendium Studio é um recurso de pacote; as definições Homebrew ainda não possuem metadado próprio de arte. Para edição independente de arte das definições seria necessário registrar o hash como metadado do catálogo, validar o tipo no Host, preservar revisões, filtrar rascunhos e incluir o arquivo na distribuição/persistência de assets; não se usa uma URL arbitrária nem se sobrescreve a arte do pacote.

Atualização: a arte própria do catálogo Homebrew foi implementada na [nota 0345](0345-arte-definicoes-conteudo.md).

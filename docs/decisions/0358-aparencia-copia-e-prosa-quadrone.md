# 0358 — Aparência da cópia e prosa compartilhada

## Contexto
Tidy permite nome, descrição e arte no documento possuído. O VTT separa a definição de regras da instância, e a identificação narrativa já substitui a apresentação enquanto escondida.

## Decisão
O mestre personaliza a instância identificada (nome, descrição e hash de imagem opcional) com o intent revisionado `inventory.appearance`. A mesma mutação abrange personagens, NPCs, recipientes, grupos, veículos e tesouros. O Host valida o tipo de imagem; a alteração não modifica regras, recursos, quantidade ou IDs. Campos ausentes herdam a definição. Cópias personalizadas não são mescladas automaticamente nem consumidas como materiais genéricos. A aparência não é exibida enquanto não identificada; autorização de download de imagem também ignora a arte da cópia escondida. O modelo de identificação não é uma barreira geral de sigilo de regras.

A barra de formatação reutilizável `SheetProseEditor` oferece negrito, itálico, títulos e listas em campos controlados da definição, da cópia, das biografias PC/NPC e do encontro. A prosa segura compartilhada `SheetProse` usa títulos, listas, parágrafos e ênfase textual em fichas e prévias. Texto não executa HTML, macros ou documentos Foundry. Referências e rolagens ainda dependem dos marcadores reais autorizados.

## Alternativas descartadas
Alterar a definição compartilhada, duplicar o catálogo para cada cópia ou interpretar HTML livre.

## Consequências
A personalização acompanha a instância em transferências e recuperação. A UI de descrição e a biografia usam o mesmo componente React; mantém-se a distinção entre texto e execução. A alteração de schema exige versão de protocolo nova.

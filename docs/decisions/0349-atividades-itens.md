# 0349 — Atividades de uso de itens

## Contexto

Tidy Quadrone (37992034, ItemActivitiesTab e colunas de tempo/usos) mostra várias atividades no mesmo item. O motor nativo resolvia um uso, conjuração, invocação e ataques, mas não vários usos nomeados com custos distintos.

## Decisão

Equipamento comum e item mágico podem declarar até 20 atividades de uso, identificadas por ID estável, nome, requisito de ativação (carregado/equipado/sintonizado), tempo de ativação informativo, quantidade consumida e partes de `ItemUse`. Uma variante pode declarar sua lista em substituição à do item. A ficha de definição React edita a declaração real; o editor gera identidade estável; a ficha da instância apresenta cada uso real e o custo. O Host resolve o ID na definição vigente, confere disponibilidade da unidade e da reserva de cargas antes de rolar e usa o mesmo motor de efeitos. Não mistura consumo de quantidade e cargas da mesma cópia; a escolha de cargas respeita mínimo/máximo e saldo. Partes múltiplas são resolvidas em sequência transacional. O gabarito de área identifica a atividade.

## Limites

Sem migrar usos existentes, sem fórmulas arbitrárias, sem macros, sem duplicar as regras de conjuração/ataques/invocação. Tempo de ação é informativo tal como outros controles de ativação do VTT. Bônus temporários e ganhos permanentes usam os perfis especializados existentes; ainda não entram nas novas atividades. Consumo de outros itens e recursos do personagem é ampliado na nota 0350. Contadores independentes e execução de atividades nomeadas em NPCs ficam para etapas posteriores. A ficha não sugere que esses campos já sejam executáveis.

## Consequências

Protocolo 290; todos os novos campos são opcionais nos registros anteriores. Nenhuma alteração de coluna de banco.

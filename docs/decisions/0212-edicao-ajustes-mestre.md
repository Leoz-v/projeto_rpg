# 0212 — Edição de ajustes manuais do mestre

**Contexto.** Recriar um ajuste para corrigir um modificador perde a identidade e muda a ordem dos efeitos.

**Decisão.** Na aba Efeitos desbloqueada, o mestre pode editar nome e efeitos do mesmo ajuste manual. O Host compara o nome, efeitos e estado originais com o registro atual; uma edição desatualizada é rejeitada. Em um ajuste inativo, a edição muda apenas os efeitos guardados, sem aplicá-los. Efeitos derivados, temporários e registros legados sem procedência não recebem o comando.

**Alternativas.** Recriar o registro ou habilitá-lo temporariamente alteraria regras ou referências durante a edição. Aceitar o último envio sem comparação poderia sobrescrever uma alteração concorrente.

**Consequências.** Protocolo 158 para mestre e jogadores; sem migração SQL ou atualização da dependência Tidy.

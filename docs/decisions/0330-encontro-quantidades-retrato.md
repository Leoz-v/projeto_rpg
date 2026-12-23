# 0330 — Pré-rolagem de quantidades e retrato do encontro

A ficha de encontro Quadrone permite definir fórmulas de quantidades, rolar os resultados antes da colocação e escolher arte independente.

- Fórmulas numéricas de dados reutilizam o motor de rolagens; os limites matemáticos são verificados de modo compartilhado. Não há execução de expressões arbitrárias nem truncamento de resultados. As posições existentes são preservadas na medida do possível e o limite de 50 combatentes continua válido.
- A pré-rolagem é privada do mestre, revisionada e persistida na variante. Instâncias usam o resultado salvo sem nova rolagem; uma edição do modelo invalida as pré-rolagens. Modelos anteriores mantêm o sorteio uniforme.
- O retrato usa o fluxo de importação de assets e a validação existente. O hash pertence ao encontro salvo, não ao token, e é herdado pelas instâncias. A visibilidade de encontros permanece restrita ao mestre.
- Protocolo 280; sem migração de banco: campos opcionais no JSON existente.

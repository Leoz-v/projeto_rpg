# 0316 — Livros ativos como fontes do compêndio

O catálogo combina SRD, publicações da campanha e regras de livros ativos
nessa ordem. Uma publicação pode compartilhar tipo e identificador com uma
regra do livro. Consultar só o identificador atribuiria uma edição local
ao livro original.

O resolvedor associa cada objeto de definição verificado à revisão por
meio de um WeakMap. O índice local usa a definição que venceu a composição
do catálogo. A origem acompanha a apresentação da entrada e fica fora
dos schemas do motor. O filtro por revisão atua antes da paginação.

O seletor usa apenas os descritores ativos na mesa, disponíveis também
para jogadores. Uma revisão desativada deixa de produzir resultados.
Títulos e versões vêm do estado da sessão. O identificador da revisão
distingue exportações com metadados iguais. O contrato atual aceita um
único conjunto de regras, dnd5e-2024. A versão exibida é a do livro.
Não há consulta à biblioteca privada do mestre nem mudança no protocolo
de rede.

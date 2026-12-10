# 0200 — Equipamento mágico homebrew fixo

## Contexto
A publicação homebrew rejeita armas e armaduras mágicas, embora o motor já resolva os itens mágicos do SRD.

## Decisão
Permitir uma definição equipada com uma única base física SRD explícita e bônus fixo de 1 a 3: ataque e dano iguais para arma, CA para armadura ou escudo. Reutilizar a resolução nativa e a validação de inventário. Recusar variantes, bases homebrew, sintonização, efeitos extras e referências arbitrárias. Não copiar estatísticas derivadas nem editar a mecânica de definições publicadas.

## Alternativas descartadas
Bases dinâmicas e efeitos livres exigem validação e tradução adicionais; não fazem parte deste perfil.

## Consequências
Protocolo 146, sem migração. Testes de publicação, limites e resolução do motor. A criação e substituição nativas de rascunhos já comportam o perfil; a interface Tidy de criação e edição mecânica precisa de uma etapa coordenada.

## Integração do editor Tidy

O catálogo do mestre permite escolher a base SRD ao criar um rascunho de arma, armadura ou escudo mágico. A ficha Tidy existente recebe a identidade da base (somente leitura) e o campo Bônus Mágico. O adaptador valida 1–3, recusa mudanças na base ou campos não mapeados e envia `item_definition.replace` com a revisão esperada e a definição nativa completa. O Host mantém a autoridade; itens publicados continuam com revisão apenas descritiva. Nenhum campo do protocolo ou do pacote Tidy foi alterado.

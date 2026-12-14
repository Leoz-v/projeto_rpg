# 0235 — Editor de antecedentes e talentos

## Contexto

O editor de espécies (nota 0234) trouxe o formulário gerado do schema. Antecedentes e talentos são os próximos tipos da ferramenta de criação (nota 0231). São pequenos e usam o mesmo formulário, mas o antecedente tem uma tupla (os três atributos) e o talento tem um registro (o atributo mínimo do pré-requisito, "FOR ou DES 13"), que o formulário ainda não montava.

## Decisão

- Os dois tipos entram juntos, num PR, no registro `content-kinds.ts`: o schema do motor, o modelo em branco e a projeção na ficha do Tidy (antecedente: atributos, talento de origem, perícias e ferramenta; talento: categoria, pré-requisito e se repete).
- O formulário passa a montar **tuplas** (posições fixas, sem adicionar nem remover) e **registros** (chaves escolhidas da lista do schema, ou digitadas quando a lista não existe, cada uma com o seu valor).
- Os textos com gênero vêm do registro de cada tipo ("Nova espécie", "Novo talento", "Publicados").
- **Referências das concessões, conferidas pelo Host** ao publicar e ao editar um publicado: os talentos concedidos e as magias de `grant_spell`, inclusive dentro das opções de escolha. Vale para espécies, antecedentes, talentos e, quando chegarem, classes e subclasses. Um antecedente pode conceder um talento homebrew já publicado.

## Alternativas descartadas

- **Um PR para cada tipo:** os dois são pequenos e compartilham as mesmas peças novas do formulário.
- **Editar a tupla como uma lista comum:** permitiria dois ou quatro atributos, que o schema recusa; as posições fixas evitam o erro.

## Consequências

- Na criação de personagem, o jogador vê os antecedentes e os talentos publicados, como os do SRD.
- Sem mudança de protocolo nem de banco.

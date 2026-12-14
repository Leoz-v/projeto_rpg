# 0238 — Editor de subclasses

## Contexto

Subclasses vêm depois das classes na ferramenta de criação (notas 0231 e 0237). O schema é pequeno (classe, descrição e concessões por nível) e o motor não depende de nenhum identificador de subclasse do SRD. O ponto novo é o campo `classId`: no formulário gerado, ele seria um texto livre, e o identificador de uma classe homebrew é um código como `homebrew_3f9c…`.

## Decisão

- **Subclasses entram no registro `content-kinds.ts`** com o mesmo formulário. A ficha do Tidy, só para leitura, mostra o nome da classe principal.
- **Referências com nomes:** um tipo pode trocar no formulário os campos que citam outras entradas por uma lista de opções com os nomes (`withRefs`). Para a subclasse, a lista de classes reúne as do SRD e as da campanha. As classes em rascunho entram marcadas "(rascunho)", porque um rascunho pode citar outro. Se a classe citada deixar de existir, o valor atual continua na lista como "(não encontrada)", em vez de o seletor mostrar outra classe no lugar.
- O formulário passa a usar o `title` de uma opção fixa como rótulo.
- A conferência do Host não muda: ao publicar, a classe precisa existir no SRD ou estar publicada (nota 0232). Uma subclasse de uma classe em rascunho espera a classe ser publicada.

## Alternativas descartadas

- **Digitar o identificador da classe:** sujeito a erro e ilegível para classes homebrew.
- **Só as classes publicadas na lista:** impediria preparar a classe e a subclasse juntas, ainda em rascunho.

## Consequências

- A mesma peça serve às próximas referências (as classes de uma magia, as criaturas de uma invocação).
- Sem mudança de protocolo nem de banco.

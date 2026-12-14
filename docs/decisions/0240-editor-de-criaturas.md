# 0240 — Editor de criaturas

## Contexto

Criaturas vêm depois das magias na ferramenta de criação (nota 0231). O formulário gerado do schema cobre o bloco inteiro: tamanho, tipo, CA, PV, deslocamentos, atributos, perícias, defesas (efeitos), traços, ações, conjuração, ações lendárias e equipamento. Diferente dos tipos anteriores, uma criatura não é um item: a moldura de ficha de item do Tidy (notas 0234 a 0239) não serve. A ficha de NPC do Tidy já aceita mostrar um bloco do compêndio sem token, mas o bloco (`MonsterBlockView`) é montado pelo processo main a partir da definição e das magias do compêndio.

## Decisão

- **Criaturas entram no registro `content-kinds.ts` sem projeção de item.** A moldura é a ficha de NPC do Tidy. Ela ganha uma aba "Editar" (`editorPanel`), aberta primeiro, com o mesmo editor dos outros tipos.
- **Prévia do bloco pelo processo main:** o canal IPC `compendium:preview-monster-block` recebe a definição em edição, valida com `CreatureSchema` e as travas gerais do catálogo e devolve o bloco montado como o de qualquer monstro (`presentMonsterBlock`). O editor pede a prévia 250 ms depois da última mudança. Com erros, mantém a última versão válida. Nada muda no estado da mesa.
- **Referências com nomes (nota 0239) ganham os itens:** `itemId` (o equipamento do bloco) vira uma lista dos itens do SRD e da campanha.
- **O Host confere as criaturas** ao publicar e ao editar uma publicada: as magias da conjuração, os itens do equipamento e as outras formas (`becomes`) precisam existir.
- Rótulos em pt-BR para os campos do bloco.

## Alternativas descartadas

- **Montar o bloco no renderer:** duplicaria a apresentação que o processo main já faz para os tokens e para o compêndio.
- **Prévia só ao salvar:** o mestre não veria a CA, os ataques e as magias mudarem enquanto edita.
- **Ficha de item com um resumo:** perderia a ficha de NPC que o mestre usa na mesa.

## Consequências

- Uma criatura publicada aparece na busca de monstros e no compêndio da campanha. Os tokens nascem dela como de qualquer monstro do SRD, cada um com o próprio estado.
- Sem mudança de protocolo nem de banco. O canal IPC novo é local, sem mensagem de rede.

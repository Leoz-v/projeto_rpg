# 0184 — Biografia privada de NPC

## Contexto
O NPC tinha notas do compêndio imutáveis e um diário privado. A aba de biografia Tidy precisa dos campos narrativos próprios do token sem alterar o bloco ou misturar o diário com a biografia.

## Decisão
Reutilizar o esquema de 15 campos de biografia e a comparação atômica por campo. O novo intent `npc.biography` aceita apenas mestre ou controlador de token de monstro. O campo opcional `Token.npcBiography` é filtrado em snapshots e patches como o diário privado e não é exibido com detecção imprecisa. A coluna `npc_biography` é acrescentada ao fim das migrações da campanha com JSON vazio por padrão. O protocolo sobe para 131.

A biografia acompanha o token através das transformações. As notas e o alinhamento publicados são referências somente de leitura. O diário existente permanece separado.

## Alternativas descartadas
Editar o compêndio alteraria outras instâncias. Usar o diário como armazenamento estruturado misturaria dois documentos e arriscaria perda de texto. Publicar a biografia automaticamente violaria a privacidade esperada dos campos.

## Consequências
Os campos privados são persistidos e podem ser editados por vários controladores sem sobrescrita silenciosa. O cliente deve atualizar junto com o Host. Biografia pública, editor HTML do Foundry e links/rolagens embutidas do Foundry não são implementados.

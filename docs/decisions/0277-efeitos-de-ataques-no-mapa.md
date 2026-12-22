# 0277 — Efeitos de ataques e magias no mapa

## Contexto

Só o teleporte tinha animação no mapa. Um ataque ou os projéteis do Magic Missile apareciam apenas como texto no chat e dados na bandeja.

## Decisão

Cada tela deriva os efeitos de dois estados seguidos da própria mesa, como o teleporte: só as entradas novas de uma revisão contam. Histórico, reconexão e troca de mapa não repetem nada (`canvas/live-entries.ts`, usado pelos dois).

- **Estilo pelos dados:** o alcance e o tipo de dano do `attack_roll` escolhem corte, estocada, impacto, flecha ou projétil mágico. Um `spell_damage` com mais de um projétil lança um por resultado; sem projéteis, só o alvo mostra o impacto. Nenhuma magia é reconhecida por nome ou ID, então o homebrew funciona igual.
- **Áreas:** um `save_roll` com dano usa o gabarito com que foi resolvido (a mesma parte da magia ou, numa ação ou item, o gabarito que saiu na mesma mudança), lido do estado anterior. A forma desenhada é a exata do motor (`rules-engine/areas`). A esfera recebe um projétil de quem conjurou, o cilindro cai do alto e o resto parte da origem. Uma área que permanece irrompe uma vez; as salvaguardas seguintes marcam só quem as fez. Sem gabarito, cada alvo mostra o impacto.
- **Hora:** o efeito espera os dados 3D da sua entrada, junto com o texto do chat. Não espera o mestre aplicar o dano; só o número espera.
- **Números e avisos:** "Errou" e "Crítico!" aparecem quando o golpe chega ao alvo. O número do dano vem do `damage_applied`, já com o ajuste do mestre, na cor do tipo principal. A cura mostra o que os PV de fato subiram entre os dois estados, não o total rolado; quem não vê os PV do alvo vê só a luz. Os textos ficam acima da névoa e têm tamanho mínimo na tela. PV editados à mão não geram número.
- **Privacidade:** o alvo precisa ser visto com precisão. Quem não vê o atacante recebe só o efeito no alvo, ou só a explosão da esfera; um cone ou uma linha apontaria para ele e vira impacto em cada alvo. Perder um dos tokens de vista encerra o efeito na hora. Com um token selecionado, o mapa do mestre mostra a visão dele, e os efeitos seguem essa visão; como a prévia some por um instante a cada mudança, vale a última conhecida.
- **Desenho:** tudo por código no PixiJS, sob a névoa e a máscara de visão, sem arquivos de imagem. `canvas/combat-fx.ts` tem os golpes e o tempo de cada um; `fx-area.ts`, as áreas; `fx-elements.ts`, a matéria de cada tipo de dano (faíscas, brasas, cristais, arcos, gotas); `fx-brush.ts`, os pincéis: texturas suaves geradas uma vez, sprites reaproveitados e luz somada ao mapa. Cada quadro depende só do tempo, sem estado de partículas.
- **Sons gravados:** a síntese não convenceu em gelo, raio, líquidos e metal. O usuário escolheu de ouvido entre misturas de gravações em CC0 (`public/fx-audio/`, com a origem de cada arquivo em `LICENSE.txt`). As receitas ficam em `canvas/fx-recordings.ts`: camadas com volume, início, corte, velocidade, filtro e posição, que também aceitam um som sintetizado por baixo. Só entra licença que permita redistribuir sem condições. Sem o arquivo, toca a versão sintetizada.
- **Sons sintetizados:** o que não tem gravação, em `canvas/fx-sound.ts`: cada som é uma lista de tons e ruídos filtrados, por tipo de dano e por arma, em estéreo e com três variações. As explosões têm estágios (estalo, corpo grave, fogo que se abre, ronco e brasas). Um eco sintetizado e um compressor juntam tudo. As amostras são desenhadas enquanto os dados rolam e ficam guardadas. Tocam ao sair, ao chegar, na explosão, na cura e no teleporte, só com as animações completas e sem movimento reduzido.
- **Mapa 3D:** o mesmo desenho, na camada sobre a cena. Golpes, projéteis e textos seguem a posição projetada dos tokens; as áreas passam por uma lente (`FxLens`) que projeta cada ponto sobre o terreno, com relevo e perspectiva, e dá altura ao fogo e à fumaça. Como essa camada fica acima da névoa e da cena, uma área só aparece a quem vê alguém dentro dela, e paredes não cobrem os efeitos.
- **Preferência:** o botão "Efeitos no mapa", no canto dos dois mapas, abre as opções deste computador: animações e números, só números e avisos, ou desligados; e o volume, que começa em 50%. Desligar vale também para a névoa do teleporte. Com movimento reduzido no sistema, só um anel parado marca o alvo.

## Alternativas descartadas

- **Mensagem de efeito enviada pelo Host:** exigiria mudar o protocolo para repetir o que as entradas já dizem.
- **Imagens animadas:** exigem arte com licença compatível e aumentam o app.
- **Animação por magia:** obrigaria a configurar cada uma. O campo opcional veio na nota 0278.

## Consequências

Um erro de arma não registra o tipo de dano: corpo a corpo, vira um corte genérico. Um personagem com mais de um token no mapa não tem origem definida nos projéteis sem ataque. Uma área sem ninguém dentro não gera rolagem e, por isso, não tem efeito. Magias com várias áreas (Meteor Swarm) mostram só a do gabarito.

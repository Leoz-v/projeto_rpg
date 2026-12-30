# 0388 — Mapas 3D mais leves sem aceleração de vídeo

## Contexto

Sem aceleração de vídeo (driver ausente ou bloqueado, máquina virtual, CI), o Chromium desenha o WebGL no processador (SwiftShader). A cena 3D é redesenhada o tempo todo, mesmo parada. No editor, com um mapa vazio, cada quadro levava cerca de 330 ms, e um clique chegava a passar de 700 ms. Na CI, os testes do editor chegavam perto do limite de 90 s e um deles o estourou no PR #386.

Desligando um recurso por vez, a oclusão de ambiente tomava cerca de metade do quadro, e a suavização de bordas, boa parte do resto. As sombras quase não pesavam.

## Decisão

`softwareRendering.ts` lê o nome do renderizador num contexto WebGL descartável, uma vez por janela. Se for um renderizador por software conhecido, as cenas de mapa 3D (editor e mesa) abrem sem oclusão de ambiente e sem suavização. Com placa de vídeo, nada muda. Um nome desconhecido mantém a qualidade cheia.

## Alternativas descartadas

- **Redesenhar só quando algo muda:** pouparia bateria e placa de todos, mas água, luzes, modelos animados e efeitos precisam avisar cada mudança. Fica como possível trabalho futuro.
- **Medir os quadros e baixar a qualidade aos poucos:** a suavização não muda depois de criado o contexto, e a imagem mudaria durante o uso.
- **Dividir os testes ou aumentar o limite:** esconderia a lentidão e não ajudaria quem joga sem aceleração.

## Consequências

- O quadro do editor caiu para cerca de 130 ms no mesmo computador, com SwiftShader.
- A CI passa a testar os mapas 3D sem esses dois recursos; a qualidade cheia só é exercitada numa máquina com placa.
- Ainda é lento sem placa: a cena continua sendo redesenhada sem parar.
- Sem a oclusão, o céu fica num azul um pouco mais escuro; o terreno, a grade e os controles ficam iguais.

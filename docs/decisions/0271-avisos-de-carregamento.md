# 0271 — Avisos de carregamento

## Contexto

A imagem do mapa 2D chegava do Host sem nenhum aviso, e uma falha deixava o mapa sem fundo, também em silêncio. Quem entrava numa mesa via só "Conectando…", sem poder desistir. O programa só mostrava a janela depois de carregar a tela.

## Decisão

- `LoadingNotice` é o aviso único das esperas. Surge depois de 0,3 s, para não piscar no que é rápido, e não recebe cliques: a mesa continua utilizável.
- O cliente conta os pedaços que chegam de cada arquivo (`AssetChunk` já traz `index` e `count`) e avisa a tela por `assetProgress`. O protocolo de rede não muda.
- **Mapa 2D:** se a imagem falhar depois das novas tentativas automáticas (nota 0268), aparece "Tentar de novo".
- **Mapa 3D:** o mesmo aviso, com a etapa (receber, montar o terreno, colocar os objetos), e "Tentar de novo" se falhar.
- **Entrar na mesa:** "Procurando o Host…" vira "Recebendo a mesa…" quando o Host aceita a entrada (evento `connecting`). "Cancelar" usa o cancelamento que `leaveTable` já fazia.
- **Abrir o programa:** a janela aparece logo, com o fundo do app e "Abrindo…" escrito no próprio `index.html`.

## Alternativas descartadas

- **Tela de abertura com logotipo ou tempo mínimo:** atrasaria um programa que abre em cerca de um segundo.
- **Tela inteira de carregamento sobre a mesa:** impediria conversar e jogar enquanto o mapa chega.

## Consequências

- A porcentagem avança a cada 512 KiB: uma imagem menor que isso passa direto de nada a completa.
- Hospedar continua com o botão "Abrindo…".
- A cor de fundo está repetida no `index.html` e em `src/main/index.ts`, porque aparece antes do CSS.

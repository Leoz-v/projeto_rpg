# 0289 — Estúdio de efeitos

## Contexto

Os efeitos do mapa (notas 0277 e 0278) têm a aparência escrita no código, por tipo de dano. O usuário quer criar e ajustar os próprios, com som, sem depender de uma mudança no app.

## Decisão

Um estúdio nativo no Homebrew, só para o mestre, em etapas:

1. **Efeito como dado e prévia (esta entrega).** `MapEffect` (`src/shared/map-effect.ts`) descreve movimento, matéria, cores, tamanho, rapidez, brilho, partículas, fumaça, rastro, peso e os sons ao sair e ao chegar. Quem desenha é o mesmo código da mesa, que lê o design do evento quando há um.
2. **Salvar na campanha e ligar a magias e armas**, inclusive as do SRD, com envio aos jogadores. Mudará o protocolo.
3. **Modo avançado por camadas**, só se o modo simples não bastar.

Detalhes da primeira etapa:

- **Os modelos são os efeitos do app escritos como dados** (`canvas/effect-presets.ts`). Um teste compara cada desenho com o da mesa, quadro a quadro: o estúdio não pode divergir do jogo.
- **O palco** (`canvas/EffectStage.ts`) tem relógio próprio: tocar, repetir, câmera lenta e qualquer quadro, para frente ou para trás. Isso é possível porque cada quadro depende só do tempo.
- **Os sons** vêm da biblioteca do app: os prontos (`mix:`) ou as gravações avulsas (`file:`), com volume, tom, grave e eco.
- Nada é salvo nesta etapa, e a tela avisa.

## Alternativas descartadas

- **Editor por camadas já no começo:** muitos controles antes de saber quais fazem falta.
- **Importar imagens e áudio:** traz licenças, arquivos grandes e transferência entre jogadores. O Pixabay, por exemplo, não permite redistribuir o arquivo avulso, e o repositório é público.
- **Escrever efeitos em script:** contra o princípio de conteúdo declarativo.

## Consequências

Os limites do schema (tamanho até 2×, quantidades até 2×) mantêm qualquer efeito leve o bastante para a mesa. Um valor novo no desenho precisa valer 1 por padrão, para não mudar os efeitos existentes. `PROTOCOL_VERSION` e o banco não mudam nesta etapa.

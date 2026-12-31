# 0400 — Voz pela mesa quando não há caminho direto

Complementa a [nota 0398](0398-chat-de-voz.md) e revê a alternativa "som passando pelo Host", descartada nela.

## Contexto

A voz só funcionava entre computadores que se alcançam pela rede. Quem entra por um túnel (Cloudflare, playit) alcança o Host, mas não os outros participantes: jogava e via "sem conexão" na voz. A voz precisa funcionar em qualquer conexão com que se entra na mesa.

## Decisão

- **Direto primeiro, mesa como reserva, por par.** Enquanto a ligação WebRTC com uma pessoa não está aberta, inclusive nos primeiros instantes e depois de uma queda, o som para ela vai pela conexão da mesa. Quando a direta abre, o som muda para ela.
- **Formato:** Opus a 24 kbit/s em pacotes de 40 ms, feito com o WebCodecs do Chromium, sem biblioteca nova. O microfone fechado não gera pacotes.
- **Mensagens:** ação `audio` em `VoiceCommand` e mensagem `VoiceAudio`, em JSON e base64 como o resto do protocolo. `PROTOCOL_VERSION = 311`.
- **O Host confere** quem está na voz, o silêncio e a conversa reservada antes de repassar. Tem um limite próprio de pacotes, para o som não consumir o dos comandos.
- **Atraso:** o Host e o cliente descartam pacotes se a fila de saída está cheia. Quem ouve espera 80 ms antes de tocar, até 240 ms em rede irregular, e descarta o atraso acumulado.
- **Tela:** a etiqueta "pela mesa" substitui "sem conexão". As tentativas de ligação direta continuam, de 4 s a 60 s de intervalo.

## Alternativas descartadas

- **Servidores STUN e TURN de fora:** criariam dependência de nuvem, e o STUN não resolve todas as redes.
- **Tudo pela mesa:** mais atraso e mais peso na internet do mestre sem necessidade.
- **Frames binários:** economizariam cerca de metade dos bytes, mas criariam um segundo formato de mensagem só para isto.

## Consequências

- Cada voz repassada ocupa cerca de 75 kbit/s por ouvinte na internet do mestre, só enquanto a pessoa fala.
- O som pela mesa tem a proteção da conexão da mesa, não a criptografia entre as duas pessoas do WebRTC: o computador do mestre o recebe aberto.
- A conexão da mesa é TCP: uma perda de pacote ou um arquivo grande sendo baixado pode cortar a voz por instantes.

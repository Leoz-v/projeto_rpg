# 0398 — Chat de voz

## Contexto

O grupo precisava de outro programa para conversar durante a partida. O projeto não depende de nuvem para jogar, então a voz também não pode depender.

## Decisão

- **Som direto entre as pessoas:** WebRTC, uma conexão por par, criptografada, sem servidores de STUN ou TURN. Os caminhos são os endereços da rede local ou virtual (Radmin, Tailscale, ZeroTier).
- **Host apresenta e decide:** `VoiceRoom` guarda, em memória, quem está na sala, quem foi silenciado e a conversa reservada, e repassa os sinais de conexão. Nada entra no estado da sessão nem na campanha. `PROTOCOL_VERSION = 310`.
- **Quem ouve quem** vem do Host, em `audible` e `silenced`. Quem fala não envia som a quem está fora da conversa reservada, e quem ouve não toca quem o mestre silenciou.
- **Conversa reservada:** o mestre e os escolhidos só se ouvem entre si. Os demais não recebem aviso. Acaba quando o mestre sai da voz ou não resta mais ninguém nela.
- **Microfone:** detecção de voz ou tecla, com cancelamento de eco e de ruído do Chromium. O filtro roda num AudioWorklet, que não para com a janela minimizada, e guarda 30 ms para não cortar o começo das palavras.
- **Sem microfone**, a pessoa entra e só ouve.
- **Permissão:** o Electron só libera o microfone; câmera e captura de tela são recusadas. A ocultação de endereços locais do Chromium (mDNS) fica desligada, porque impediria a conexão de quem só ouve pela rede virtual.
- As preferências (aparelhos, modo, tecla, sensibilidade e volume por pessoa) ficam só no computador.

## Alternativas descartadas

- **Som passando pelo Host:** funcionaria por túnel (playit), mas com mais atraso, falhas em rede ruim e a internet do mestre carregando todos.
- **Servidor externo de voz ou de retransmissão:** criaria dependência de nuvem.
- **Voz no estado da sessão:** mudaria a revisão e gravaria a campanha a cada mudo.

## Consequências

- Os participantes da voz veem os endereços de rede uns dos outros.
- Quem entra na mesa por túnel, sem rede virtual, joga mas não conversa por voz.
- O silêncio do mestre e a conversa reservada são cumpridos pelos apps. Um app modificado de quem fala ainda não seria ouvido por quem foi avisado de que ele está silenciado.
- Cada pessoa envia uma cópia do som para cada outra: com mesas muito cheias, pesa na internet de quem fala.
- A tecla de falar só vale com a janela do app em foco.

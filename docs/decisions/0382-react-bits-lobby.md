# 0382 — Animação da capa do lobby

A capa fica visível enquanto o mestre prepara a campanha ou o jogador aguarda o endereço da mesa. O brilho do título e as brasas se repetem em ritmos diferentes, com uma versão estática para quem prefere movimento reduzido.

Usamos o ShinyText do React Bits e adaptamos a distribuição de Particles para animar as brasas em CSS. Assim o lobby dispensa um contexto WebGL adicional. Os componentes ficam no renderer, com a licença junto ao código e no instalador. O registro do shadcn só é usado durante o desenvolvimento.

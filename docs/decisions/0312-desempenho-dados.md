# 0312 — Desempenho dos dados 3D

## Contexto
A opção de desligar as animações ficava dentro dos ajustes específicos dos dados e mantinha a bandeja 3D renderizada.

## Decisão
Expor a preferência pessoal existente também em Opções > VTT > Desempenho. Ao desativá-la, desmontar o renderizador dos dados na mesa, liberar a física, os sons e as esperas locais do chat. A opção antiga permanece sincronizada.

## Alternativas descartadas
- Criar outra preferência independente: os dois controles poderiam divergir.
- Apenas esconder o canvas: os recursos gráficos permaneceriam ativos.

## Consequências
A escolha continua salva por campanha e jogador neste dispositivo. Os resultados e os arremessos manuais continuam disponíveis pelo chat. Os dados compartilhados permanecem na campanha e podem ser administrados nas configurações dos dados. Nenhuma mudança no protocolo ou banco.

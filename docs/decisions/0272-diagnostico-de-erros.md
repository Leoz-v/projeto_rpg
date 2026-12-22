# 0272 — Diagnóstico de erros

## Contexto

Quem encontrava um erro não tinha o que mandar a quem fosse ajudar: os erros iam só ao console, que o app instalado não mostra. Alguns nem isso: a falha inesperada de uma ação virava "Erro interno do Host" sem guardar o motivo, e os avisos do servidor de rede não tinham destino. Um erro ao desenhar a tela deixava a janela vazia.

## Decisão

- `ErrorLog` (`src/main/diagnostics.ts`) grava em `<userData>/errors.log`. Ele recebe os `console.error` e `console.warn` do main, os `console.error` da tela, os erros que ninguém tratou nos dois lados e a queda de um processo.
- O arquivo troca ao passar de 256 KiB e guarda só o anterior. Erros iguais seguidos viram uma contagem.
- Antes de gravar, saem o nome do usuário do sistema nos caminhos, os endereços de rede e as chaves de identidade.
- "Copiar diagnóstico", em "Sobre", põe na área de transferência as versões, o sistema, a aceleração gráfica, um resumo da mesa em números e os últimos erros. Nada é enviado.
- Um erro ao desenhar a tela mostra "A tela parou de funcionar", com "Recarregar a tela" e o mesmo botão. A mesa vive no main e volta com a tela.
- O Host registra o tipo da ação que falhou e a pilha, nunca os dados da ação. A entrada numa mesa registra o motivo da rede (ex.: `ECONNREFUSED`).

## Alternativas descartadas

- **Envio automático ou serviço de erros (ex.: Sentry):** exigiria nuvem e mandaria dados da mesa a terceiros.
- **Anexar o arquivo da campanha:** traria fichas, notas secretas e conversas.

## Consequências

- Os nomes de funções da tela chegam encurtados. Os mapas de código publicados com a release (nota 0266) dizem o arquivo e a linha.
- Uma mensagem de erro ainda pode citar um nome da campanha; o texto do botão avisa para conferir antes de enviar.
- O registro é por computador: num problema de rede, vale pedir o do Host e o do jogador.

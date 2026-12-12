# 0229. Ciclo de vida da mesa

## Contexto

Hospedar e entrar aguardam o servidor ou a conexão. Se duas operações fossem disparadas enquanto a mesa ainda parecia vazia, ambas podiam abrir recursos e uma sobrescrever a outra no controlador.

## Decisão

O controlador mantém quatro fases: ociosa, abertura, ativa e encerramento. Hospedar ou entrar reserva a abertura antes de acessar o banco ou a rede. Enquanto há uma transição, outro pedido recebe um erro sem abrir recursos. A mesa só aparece como ativa quando a operação termina com sucesso.

Sair durante a abertura cancela a operação e espera sua limpeza. Ao encerrar uma mesa existente, a vaga fica reservada até o socket ou servidor fechar e o banco ser liberado. Pedidos repetidos de saída esperam a mesma limpeza. Uma campanha aberta ou ainda encerrando não pode ser excluída pelo app. Se a abertura falhar, o banco e o servidor já abertos são fechados antes de permitir outra tentativa.

A mudança é local ao app: não altera o protocolo de rede nem o esquema do banco.

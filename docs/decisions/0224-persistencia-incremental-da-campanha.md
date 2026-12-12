# 0224. Persistência incremental da campanha

## Contexto

Cada revisão do Host gravava todos os mapas, tokens e personagens. Mesmo um passo de um único token serializava e gravava dados de toda a campanha.

## Decisão

O banco recebe o patch comprometido na visão do mestre, incluindo as consequências que o executor acrescentou à ação. Os caminhos selecionam as linhas ou colunas afetadas; os valores vêm do estado resultante. Mudanças só da sessão, como alvos e conexões, não abrem uma transação. Entradas do chat continuam somente anexadas. Um movimento que também revela neblina ou muda outra entidade grava tudo na mesma transação.

A abertura e o encerramento ainda sincronizam o estado completo. Uma troca de coleção inteira também usa a gravação completa. Se ocorrer uma falha, o SQLite desfaz a transação; a próxima tentativa (inclusive ao sair) sincroniza todo o estado para recuperar as alterações que ainda estavam apenas em memória. Não há mudança de esquema nem de protocolo.

## Como medir

No Linux/macOS, rode `VTT_BENCH_CAMPAIGN_SAVE=1 pnpm test src/main/db/campaign-save.bench.test.ts --disableConsoleIntercept`. No PowerShell, defina `$env:VTT_BENCH_CAMPAIGN_SAVE = '1'` antes de rodar o mesmo comando sem o prefixo de ambiente. A medição movimenta um token pelo executor da sessão com 50 mapas, 2.000 tokens, 300 personagens e 10.000 mensagens, comparando a gravação completa à incremental. Mostra p50 e p95 do SQLite e do movimento mais gravação. Não mede rede, atualização da tela ou renderização do mapa.

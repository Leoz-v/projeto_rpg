# 0222. Indexação de modelos 3D em worker

## Contexto

O protocolo local já transmitia os arquivos em fluxo, mas a primeira consulta ao catálogo (ou uma atualização) ainda percorria pastas, lia cabeçalhos e analisava modelos no processo main. Pacotes grandes podiam atrasar o IPC e as mensagens da mesa.

## Decisão

Um worker Node descobre as pastas cadastradas, gera as entradas e serializa o catálogo. Ele reaproveita em memória as medidas e animações de modelos cujos metadados de arquivo não mudaram. Em cada atualização, relê as definições laterais e descarta as entradas de arquivos removidos. O main publica o índice completo uma vez por revisão e compartilha a mesma tarefa entre consultas concorrentes. Resultados de uma lista de pastas já substituída não são publicados.

O editor mostra as fases de descoberta e indexação, com total, progresso e reaproveitamento. A lista anterior permanece disponível durante a atualização. Quando o mestre salva uma cena 3D, a mesa aguarda o índice atual antes de calcular as paredes; outros comandos e a entrega de arquivos não aguardam a indexação.

## Consequências

O índice e o cache de cabeçalhos duram até o encerramento do app, sem migração e sem armazenamento adicional em disco. A primeira leitura após reiniciar usa o worker novamente. O bundle do worker fica fora do ASAR para ser carregado também no instalador.

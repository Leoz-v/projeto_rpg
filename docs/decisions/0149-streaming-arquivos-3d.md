# 0149 — Streaming de arquivos do catálogo 3D

## Contexto

O protocolo `vtt-3d://` lia cada modelo ou textura inteiro com `readFileSync` no processo main, bloqueando a sessão e duplicando buffers ao construir a resposta.

## Decisão

Servir arquivos com I/O assíncrona e stream de leitura com contrapressão, em blocos de 64 KiB. O limite inicial é 512 MiB por arquivo, incluindo texturas e arquivos auxiliares, com resposta 413 acima dele. Verificar caminhos reais e tamanho antes de servir, preservar MIME, CORS e cache e informar o comprimento. O descritor é fechado ao terminar, cancelar ou falhar a leitura. Erros antes da resposta geram status HTTP; erros durante o streaming interrompem o corpo.

## Alternativas descartadas

- Manter leitura síncrona: bloqueia o main.
- Usar apenas `readFile` assíncrono: evita bloquear na leitura, mas mantém o arquivo inteiro na memória.

## Consequências

Modelos maiores que o limite não são servidos; o limite pode ser revisto com base no uso real. O catálogo e a extração de metadados continuam síncronos nesta correção, e os loaders ainda podem alocar o arquivo inteiro no renderer. Sem alterações no protocolo de rede ou no banco.

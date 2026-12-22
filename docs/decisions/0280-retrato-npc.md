# 0280 – Retrato independente do NPC

## Contexto

A Quadrone distingue a arte da ficha da textura do token; a ficha React de personagem também oferece essa distinção. A edição da arte de NPC antes substituía a imagem do mapa.

## Decisão

Guardar `npcPortrait` por instância. Ausência mantém a apresentação antiga (usa a textura); `null` limpa apenas a ficha. O modo Token usa a textura, com controles explicitamente nomeados; os demais formatos usam exclusivamente o retrato quando declarado. O mestre importa pelo mesmo seletor nativo; o Host verifica a imagem e o valor anterior contra mudanças concorrentes. A arte privada da ficha segue a visibilidade do NPC completo e os downloads autorizados.

## Consequências

Protocolo 252 e migração do banco com coluna opcional: não substitui imagens anteriores nem altera outras instâncias. Não se criou um catálogo global de retratos nem se duplicou a ficha do personagem.

# 0281 – Biografia pública de NPC

## Contexto

A Quadrone separa as biografias pública e privada. A ficha React anterior mantinha apenas os campos privados.

## Decisão

Texto público por instância, independente da variante e dos campos privados. Reutilizar o editor local com rascunho separado e comparação do valor anterior no Host. A publicação requer confirmação na interface. O leitor limitado só recebe o texto de NPCs identificados com precisão; detecção imprecisa, ocultação e perda de visibilidade não divulgam biografia. Não expor a definição completa ou converter automaticamente notas privadas em públicas.

## Consequências

Protocolo 253 e coluna opcional no banco. Campanhas anteriores continuam sem biografia pública até que alguém publique explicitamente.

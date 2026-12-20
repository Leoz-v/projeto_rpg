# 0261 — Motor independente de dados 3D (MIT)

**Contexto:** os controles e contratos do VTT foram escritos no projeto para a integração de dados. O renderer anterior derivava de Dice So Nice (AGPL); o VTT mantém licença MIT para o código e CC BY 4.0 para o SRD (nota 0046). Precisa preservar a experiência e a autoridade do Host sem importar o código AGPL.

**Decisão:** recuperar as partes originais de Projeto RPG, inclusive regras, protocolo, persistência, controles React/Quadrone e testes. A partir de uma base anterior à importação, implementar independentemente a geometria, materiais, etiquetas e apresentação em TypeScript estrito. Three.js 0.184.0 (MIT) é dependência local de renderização de dados, sem substituir PixiJS no mapa, sem pacote separado ou ativação. Reutilizar código original e ativos com licença verificada, não portar implementação AGPL. Nenhuma rolagem aleatória no renderer altera a face do Host.

**Alternativas descartadas:** copiar o renderer anterior e mudar a licença indicada; reproduzir regras de D&D ou física como estado de rede; substituir o renderer do mapa; criar módulo opcional.

**Consequências:** contratos e privacidade continuam no Host. Configurações, gestos e visualização local são declarativos; não há execução de script ou serviço externo. A substituição avança com testes Vitest e dois clientes Electron. Recursos ainda não integrados são especificação no roteiro, não funcionalidades concluídas. Ver src/renderer/src/dice/README.md e docs/network-protocol.md. Os números devem ser reconciliados com a main antes do PR.

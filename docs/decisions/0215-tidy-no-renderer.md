# 0215 — Tidy faz parte do renderer

**Contexto.** A nota 0214 eliminou o bundle de outro repositório, mas ainda mantinha a ficha como pacote pnpm próprio.

**Decisão.** Mover as fichas Quadrone para `src/renderer/src/tidy/`, sem manifesto, build, lockfile ou suíte independente. Os componentes usam imports locais, e o CSS aponta diretamente para os assets dessa pasta. A instalação e as dependências são as do app; o instalador continua levando as licenças da ficha.

**Alternativas.** Manter um pacote fonte no workspace fazia sentido para uso em outros apps, mas não existe esse requisito. Espalhar a implementação por toda a interface perderia a organização e a atribuição do port.

**Consequências.** O layout da ficha e a API do Host não mudam. O VTT compila e testa a ficha como código do renderer. A documentação e os avisos do fork ficam junto do código e dos assets; o repositório original permanece intacto.

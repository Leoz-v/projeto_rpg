# 0369 — Controles nativos de conjuração na ficha de magia

## Contexto

O Tidy Quadrone (referência 379920345, FieldActivation, FieldRange e FieldDuration) usa seletores compactos para quantidade e unidade, com texto de condição. A ficha React já tem componentes V/S/M, concentração, ritual, classes e suprimentos, mas tempo, alcance e duração ainda eram entradas textuais genéricas.

## Decisão

Projetar os valores textuais existentes em seletores pt-BR com quantidade quando aplicável, condição/gatilho de conjuração, duração limitada (Até) e opção Texto personalizado. As escolhas gravam as expressões nativas em inglês, sem mudar o schema. A leitura de uma entrada não regrava nenhum valor; texto não representável entra em modo livre sem aproximação. Editar uma quantidade mantém a grafia inglesa de alcance e o prefixo da duração (incluindo os importados); os gatilhos preservam o conteúdo original até edição explícita. O texto da descrição, nomes de classes e demais conteúdos originais não são traduzidos. A configuração mecânica de reação continua em Atividades, separada de seu texto de gatilho.

O motor reconhece a representação de pés já usada pelo SRD (feet), singular (foot) e abreviada pelos importados (ft) nos cálculos de reforço e Metamagia; Acelerar reconhece também 1 action. A duração de áreas reconhece o prefixo Concentration up to (sem vírgula) que já existe no catálogo. Isso não altera as fórmulas nem o estado salvo. O Host continua validando cada definição e o protocolo e schemas não mudam.

## Alternativas descartadas

Migrar todo o catálogo para campos de quantidade/unidade ou traduzir as strings persistidas: perderia expressões livres e exigiria alterar a importação e regras que leem o texto. Não se infere resolução automatizada a partir do gatilho textual.

## Validação

Testes cobrem leitura sem alteração, edição de quantidade/unidade, condições tradicionais/importadas, textos complexos livres e os formatos reconhecidos pelo motor. O cenário Electron salva uma magia com reação importada, edita o gatilho, alcance e duração, conserva a descrição original, salva texto complexo e retorna aos seletores, verificando as revisões do Host.


## Revisão da paridade

Os seletores também reconhecem as abreviações de distância mi, m e km do Studio (incluindo quantidades fracionárias), meses e anos de conjuração, condições em conjurações temporizadas e em alcance/duração especial. Parênteses aninhados equilibrados mantêm o texto e o delimitador; alternativas de conjuração e fórmulas dinâmicas permanecem em texto personalizado. A mudança explícita do checkbox de concentração sincroniza a expressão temporal reconhecida; o modelo booleano continua autoritativo. Duração instantânea exata não exige concentração, e a tela não reescreve descrições livres ou registros importados ao abrir.

Os validadores de reação e a compilação de programas Studio usam a igualdade de alcance numérico exato em pés: 60 ft e 60 feet são indistinguíveis mecanicamente, mas qualificadores, alternativas e outras unidades de distância não liberam a automação restrita. Metamagia de alcance reconhece também as unidades abreviadas, sem traduzir a definição. A forma persistida do schema e o protocolo permanecem iguais.

A conferência do catálogo local encontrou 338/339 tempos, 339/339 alcances e 339/339 durações SRD em controles próprios. No pacote exportado de 392 magias, são 392/392, 391/392 e 389/392 respectivamente. Apenas uma conjuração alternativa SRD e quatro expressões dinâmicas importadas ainda exigem texto personalizado; isso é intencional.

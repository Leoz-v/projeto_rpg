# 0383 — Unidades de medida pessoais (imperial/métrico)

## Contexto

O sistema armazena e resolve regras em unidades imperiais do SRD 5.2.1 (pés, libras, milhas e mph). Jogadores habituados ao sistema métrico precisam ler distâncias, deslocamentos, pesos e viagens em metros, quilogramas e quilômetros sem alterar a mecânica nem impor uma unidade ao restante da mesa.

## Decisão

Criar um store local no renderer (`src/renderer/src/store/measurements.ts`) persistido em `localStorage` (`vtt.measurements.v1`) com predefinições (`imperial`, `metric`, `custom`) e escolha independente por categoria:

- **Distância e comprimento:** `ft` ↔ `m` (`5 ft` / 1 quadrado = `1,5 m`, fator `0,3`).
- **Peso e carga:** `lb` ↔ `kg` (`2 lb` = `1 kg`, fator `0,5`).
- **Viagem e longas distâncias:** `mi` / `mph` ↔ `km` / `km/h` (`1 mi` = `1,5 km`, fator `1,5`).

A preferência é acessível em **Opções → Unidades de medida** e como seção **Unidades de medida** em **Opções → VTT → Aplicativo**, com prévia das conversões e integração ao botão **Restaurar padrões**. A conversão é aplicada apenas na apresentação visual (fichas, inventário, recipientes, grupo, veículo, viagens, bloco de monstro, magias, régua 2D/3D e HUDs de token/luz).

## Alternativas descartadas

- **Converter no motor de regras ou no Host:** violaria a separação entre regras canônicas e apresentação, além de misturar preferências pessoais com o estado compartilhado da sessão.
- **Usar fatores físicos exatos (0,3048 m, 0,453592 kg, 1,60934 km):** produziria números quebrados difíceis de ler na mesa em vez dos valores arredondados convencionais de RPG.

## Consequências

- Sem mudança de `PROTOCOL_VERSION`, schemas ou migrações de banco.
- Cada jogador escolhe suas unidades independentemente no próprio computador.
- Entradas editáveis canônicas e cálculos de regra continuam exclusivamente em unidades do SRD.

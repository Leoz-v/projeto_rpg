# 0284 – Dados de Vida e descanso curto do NPC

## Contexto

A ficha de personagem possui Dados de Vida gastos e cura durante o descanso curto. O NPC recuperava apenas recursos porque não armazenava dados gastos.

## Decisão

Derivar a reserva exclusivamente da fórmula publicada de PV quando ela declara um único tipo de dado padrão. Fórmulas fixas, mistas ou fora do limite não provam uma reserva. O mestre escolhe quantos dados gastar no diálogo de descanso curto; zero mantém o comportamento anterior. O Host valida reserva, controle e estado anterior, rola cada dado, aplica CON (mínimo 1) e respeita bloqueios de cura. O descanso longo recupera a reserva, de acordo com o motor SRD atual. O log e a reserva são privados ao mestre/donos, sem mudar o bloco.

## Consequências

Protocolo 256 e coluna opcional no banco. Dados já gastos não são derivados do ND nem do PV atual; campanhas anteriores começam sem gasto declarado. O ajuste de PV máximos temporário e PV temporários continuam separados.

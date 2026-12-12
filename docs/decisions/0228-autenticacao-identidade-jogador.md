# 0228 — Autenticação da identidade do jogador

## Contexto

O UUID do jogador é público no estado da mesa. A senha da campanha autoriza a entrada, mas não comprova a posse de um UUID já registrado. O mestre precisa confiar nas permissões ligadas a esse id mesmo depois de desconectar o jogador.

## Decisão

O cliente gera uma chave Ed25519 por instalação, mantida em `app.db` e usada apenas no processo main. Após o handshake inicial, o Host envia um desafio aleatório de 32 bytes. A assinatura vincula campanha, jogador e desafio; o Host verifica a prova e registra a chave pública para novos ids antes de conectar. Reconexões precisam da mesma chave. O banco da campanha recebe uma migração aditiva; a chave pública nunca entra nos snapshots ou patches. A senha da mesa, lotação, prazo e bloqueio do id do mestre continuam válidos. O protocolo sobe para 162.

## Alternativas descartadas

- UUID ou senha da mesa como credencial: são compartilhados e não identificam o jogador.
- Token de reconexão enviado como segredo: uma chave assimétrica evita expor a credencial privada a outros Hosts.
- Vincular automaticamente a primeira chave de um id legado: permite apropriar-se de uma identidade antiga.

## Consequências e migração

O transporte continua WebSocket sobre VPN confiável; a assinatura autentica o jogador, não substitui a autenticação do Host/túnel. A chave privada fica no SQLite local, protegida pelo perfil do sistema operacional (não há cofre criptográfico adicional); não compartilhe o arquivo `app.db`. Mantenha backup privado dele.

Campanhas anteriores preservam jogadores, fichas e vínculos, mas não têm chaves dos jogadores antigos. Para evitar apropriação, o Host recusa esses ids até um vínculo explícito. Nesta versão, a recuperação é uma operação local e manual do mestre, com o app fechado e backup prévio dos bancos. Depois de tentar entrar na campanha pela versão nova (o app cria a chave local antes de conectar), o jogador envia **somente** o id e a chave pública (obtidos por uma ferramenta SQLite no seu `app.db`):

```sql
SELECT key, value FROM settings
WHERE key IN ('player_id', 'player_identity_public_key');
```

O mestre confirma a identidade e a chave por um canal independente (não confie apenas no nome ou UUID enviado pela rede). Com a campanha migrada e fechada, registra no banco dessa campanha o id e a chave pública verificados:

```sql
INSERT INTO player_identity_keys (player_id, public_key)
VALUES ('UUID confirmado', 'chave pública hexadecimal confirmada');
```

Se uma chave já cadastrada foi perdida, o mestre pode substituir **somente** a chave daquele id, após verificar novamente a identidade do jogador, com a campanha fechada:

```sql
UPDATE player_identity_keys SET public_key = 'nova chave pública confirmada'
WHERE player_id = 'UUID confirmado';
```

Nunca apague o vínculo para permitir uma nova reivindicação automática; a chave privada não deve ser copiada para a campanha. A recuperação ainda não possui interface gráfica. A perda do id local também requer recuperação administrativa separada.

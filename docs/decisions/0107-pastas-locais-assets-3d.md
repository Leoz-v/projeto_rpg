# 0107 — Pastas locais de modelos 3D configuráveis pelo usuário

## Contexto

Os pacotes de modelos `.glb` embutidos em `resources/3d-assets/` (nota 0056) dão um ponto de partida para montar mapas 3D, mas são limitados e vivem na pasta de instalação do app (`process.resourcesPath/3d-assets`), que é somente leitura ou sobrescrita a cada atualização automática via `electron-updater`.

Os usuários precisam trazer suas próprias coleções de arquivos `.glb` (com `.model.json` / `catalog.json` opcionais) sem copiar arquivos para dentro da instalação do VTT nem perdê-los ao atualizar o app.

## Decisão

1. **Catálogo `vtt-3d://` multi-raiz (`create3dAssetController`):**
   - Os pacotes embutidos continuam em `vtt-3d://models/<pack>/<arquivo>`, preservando compatibilidade com mapas já salvos.
   - Pastas externas são servidas em `vtt-3d://custom/<folderId>/<arquivo>`, onde `<folderId>` é o prefixo SHA-256 (12 hex) do caminho resolvido da pasta, com proteção contra *path traversal* e codificação de segmentos de URL.
   - `vtt-3d://catalog.json` usa `Cache-Control: no-cache` e suporta invalidação explícita (`invalidate()`) quando pastas são adicionadas, removidas ou recarregadas. Pastas ausentes ou desconectadas são ignoradas sem erro.
2. **Persistência compatível com a instalação e atualizações:**
   - As pastas adicionadas pelo usuário ficam em `Preferences.asset3dFolders` no `app.db` (dentro de `userData`), que sobrevive a atualizações e reinstalações.
   - A pasta `<userData>/3d-assets` também é escaneada automaticamente quando existe.
3. **IPC e UI no editor 3D:**
   - Novos canais IPC (`assets3d:list-folders`, `assets3d:add-folder`, `assets3d:remove-folder`, `assets3d:reload`) usando `dialog.showOpenDialog({ properties: ['openDirectory'] })` no processo main.
   - O inspetor de assets do editor 3D ganha botões para adicionar pasta, recarregar o catálogo e remover pastas configuradas (com indicação visual caso uma pasta não exista mais no disco).

## Alternativas descartadas

- **Copiar os `.glb` do usuário para `resources/3d-assets/`:** quebra em instalações sem permissão de escrita (`Program Files`, AppImage) e é apagado em atualizações do `electron-updater`.
- **Copiar todos os `.glb` para `userData`:** duplicaria gigabytes de arquivos que o usuário já organiza em disco.

## Consequências

- Nenhuma mudança em `PROTOCOL_VERSION` nem migração de banco (`preferences` já é um JSON em `settings` no `app.db`).
- Usuários podem apontar qualquer pasta local de modelos `.glb` e recarregar o catálogo sem reiniciar o VTT.

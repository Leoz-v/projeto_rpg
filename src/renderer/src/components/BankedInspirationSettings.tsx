import { useRef, useState } from 'react';
import type { BankedInspiration } from '../../../shared/protocol';
import { sendIntent } from '../store/table';

export function BankedInspirationSettings({ config, isGm }: { config: BankedInspiration | undefined; isGm: boolean }) {
  const enabled = config?.enabled ?? false;
  const gmOnly = config?.gmOnly ?? true;
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<string|null>(null);
  const pending = useRef(false);
  async function update(next: {enabled:boolean;gmOnly:boolean}) {
    if (!isGm || pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try { setError(await sendIntent({kind:'banked_inspiration.configure',data:next})); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally {pending.current=false;setBusy(false);}
  }
  return <div className="stack">
    <label className="check"><input type="checkbox" checked={enabled} disabled={!isGm||busy} onChange={e=>void update({enabled:e.target.checked,gmOnly})} /> Ativar inspiração acumulada</label>
    <label className="check"><input type="checkbox" checked={gmOnly} disabled={!isGm||busy||!enabled} onChange={e=>void update({enabled,gmOnly:e.target.checked})} /> Gerenciamento exclusivo do mestre</label>
    <p className="hint">Escolha a fonte em Configurações da Ficha → Traços especiais. A fonte utiliza os usos restantes de um recurso da ficha; desativar não gasta nem recupera usos.</p>
    {error&&<p role="alert" className="error">{error}</p>}
  </div>;
}

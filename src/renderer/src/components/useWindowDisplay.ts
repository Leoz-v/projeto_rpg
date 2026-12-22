import { useCallback, useEffect, useRef, useState } from 'react';
import type { WindowDisplay, WindowDisplayPatch } from '../../../shared/ipc';

/** Native state comes from the main process, including the keyboard accelerator and OS changes. */
export function useWindowDisplay() {
  const [state, setState] = useState<WindowDisplay | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const revision = useRef(0);
  useEffect(() => {
    let active = true;
    const unsubscribe = window.vtt.onWindowDisplay(value => {
      revision.current += 1;
      setState(value);
    });
    const initialRevision = revision.current;
    void window.vtt.getWindowDisplay().then(result => {
      if (!active || initialRevision !== revision.current) return;
      if (result.ok) setState(result.value);
      else setError(result.error.message);
    }).catch(() => {
      if (active) setError('Não foi possível consultar a janela.');
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  const change = useCallback(async (patch: WindowDisplayPatch) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    const requestedRevision = revision.current;
    try {
      const result = await window.vtt.setWindowDisplay(patch);
      if (!result.ok) setError(result.error.message);
      else if (requestedRevision === revision.current) setState(result.value);
    } catch {
      setError('Não foi possível alterar a janela.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, []);
  return { state, busy, error, change };
}

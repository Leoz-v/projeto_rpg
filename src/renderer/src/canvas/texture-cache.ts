/** Esperas antes de tentar de novo uma imagem que falhou (o download do Host pode ter caído ou expirado). */
const RETRY_MS = [2_000, 6_000, 20_000];

interface Entry<T> {
  value: Promise<T | null>;
  /** Mapas trocados até o último uso. */
  usedAt: number;
}

/**
 * Imagens do palco 2D, por chave (nota 0268). Uma falha é tentada de novo, e
 * quem pediu recebe a imagem quando ela chegar. Ao trocar de mapa, sai do cache
 * o que não foi usado nem no mapa atual nem no anterior. Nada é destruído aqui:
 * um sprite pode ainda usar a imagem, e o PixiJS libera a GPU do que fica parado.
 */
export class TextureCache<T> {
  private readonly entries = new Map<string, Entry<T>>();
  private readonly timers = new Map<ReturnType<typeof setTimeout>, () => void>();
  private maps = 0;
  private closed = false;

  get size(): number {
    return this.entries.size;
  }

  get(key: string, load: () => Promise<T | null>): Promise<T | null> {
    const known = this.entries.get(key);
    if (known) {
      known.usedAt = this.maps;
      return known.value;
    }
    const entry: Entry<T> = { usedAt: this.maps, value: Promise.resolve(null) };
    this.entries.set(key, entry);
    entry.value = this.load(key, entry, load);
    return entry.value;
  }

  mapChanged(): void {
    this.maps++;
    for (const [key, entry] of this.entries) if (entry.usedAt < this.maps - 1) this.entries.delete(key);
  }

  close(): void {
    this.closed = true;
    this.entries.clear();
    for (const [timer, wake] of this.timers) {
      clearTimeout(timer);
      wake();
    }
    this.timers.clear();
  }

  private async load(key: string, entry: Entry<T>, load: () => Promise<T | null>): Promise<T | null> {
    let value = await load();
    for (const ms of RETRY_MS) {
      if (value !== null) return value;
      await this.wait(ms);
      // Saiu do cache enquanto esperava: ninguém mais precisa dela.
      if (this.closed || this.entries.get(key) !== entry) return null;
      value = await load();
    }
    // Sem sucesso: o próximo desenho pede de novo.
    if (value === null && this.entries.get(key) === entry) this.entries.delete(key);
    return value;
  }

  private wait(ms: number): Promise<void> {
    if (this.closed) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        resolve();
      }, ms);
      this.timers.set(timer, resolve);
    });
  }
}

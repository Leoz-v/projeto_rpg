import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';

/** Credencial local do jogador. Nunca faz parte do estado compartilhado ou IPC. */
export function generateIdentityPrivateKey(): string {
  return generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' }).toString('hex');
}

function privateKeyOf(encoded: string) {
  const key = createPrivateKey({ key: Buffer.from(encoded, 'hex'), type: 'pkcs8', format: 'der' });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Chave de identidade inválida');
  return key;
}

export function identityPublicKey(privateKey: string): string {
  return createPublicKey(privateKeyOf(privateKey)).export({ type: 'spki', format: 'der' }).toString('hex');
}

function transcript(campaignId: string, playerId: string, nonce: string): Buffer {
  return Buffer.from(JSON.stringify(['vtt-player-identity-v1', campaignId, playerId, nonce]), 'utf8');
}

export function proveIdentity(privateKey: string, campaignId: string, playerId: string, nonce: string): { publicKey: string; signature: string } {
  return {
    publicKey: identityPublicKey(privateKey),
    signature: sign(null, transcript(campaignId, playerId, nonce), privateKeyOf(privateKey)).toString('hex'),
  };
}

export function verifyIdentity(publicKey: string, signature: string, campaignId: string, playerId: string, nonce: string): boolean {
  try {
    if (!/^[0-9a-f]{88}$/.test(publicKey) || !/^[0-9a-f]{128}$/.test(signature)) return false;
    const key = createPublicKey({ key: Buffer.from(publicKey, 'hex'), type: 'spki', format: 'der' });
    if (key.asymmetricKeyType !== 'ed25519' || key.export({ type: 'spki', format: 'der' }).toString('hex') !== publicKey) return false;
    return verify(null, transcript(campaignId, playerId, nonce), key, Buffer.from(signature, 'hex'));
  } catch {
    return false;
  }
}

export interface PlayerIdentityKeys {
  get(playerId: string): string | undefined;
  /** Registro somente de uma identidade nova; nunca substitui uma chave. */
  register(playerId: string, publicKey: string): void;
}

export function memoryIdentityKeys(): PlayerIdentityKeys {
  const keys = new Map<string, string>();
  return {
    get: id => keys.get(id),
    register: (id, key) => {
      if (keys.has(id)) throw new Error('Identidade já registrada');
      keys.set(id, key);
    },
  };
}

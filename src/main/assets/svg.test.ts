import { describe, expect, it } from 'vitest';
import { isSafeSvg } from './svg';
import { assetResponse } from './protocol';
import { AssetStore, sha256Hex } from './store';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const wrap=(content:string,width=512,height=512)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+String(width)+'" height="'+String(height)+'">'+content+'</svg>');
describe('SVG estático',()=>{
  it('aceita vetores, referências locais e mantém os bytes originais',async()=>{
    const svg=wrap('<defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/>');
    expect(isSafeSvg(svg)).toBe(true);
    const dir=await mkdtemp(join(tmpdir(),'vtt-svg-'));
    try {
      const store=new AssetStore(dir);
      const stored=store.put(svg);
      expect(stored).toMatchObject({mime:'image/svg+xml',sha256:sha256Hex(svg)});
      expect(store.read(stored.sha256)?.bytes.equals(svg)).toBe(true);
      const file=await store.openDownload(stored.sha256,new AbortController().signal);
      if(!file) throw new Error('asset ausente');
      try { expect(file.mime).toBe('image/svg+xml');expect(await file.read(0,svg.length)).toEqual(svg); }
      finally {await file.close();}
      const response=await assetResponse(new Request('vtt-asset://'+stored.sha256),()=>Promise.resolve(store.read(stored.sha256)));
      expect(response.headers.get('content-type')).toBe('image/svg+xml');
      expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(Buffer.from(await response.arrayBuffer())).toEqual(svg);
    } finally {await rm(dir,{recursive:true,force:true});}
  });
  it('rejeita XML ativo, recursos externos, entidades e tamanhos sem controle',async()=>{
    for(const bytes of [
      wrap('<script>alert(1)</script>'),wrap('<foreignObject/>'),wrap('<animate attributeName="x"/>'),
      wrap('<rect onload="alert(1)"/>'),wrap('<use href="file:///private.png"/>'),wrap('<image href="https://example.invalid/a.png"/>'),
      wrap('<use href="&#x68;ttps://example.invalid/a.svg"/>'),
      wrap('<rect fill="url(https://example.invalid/a)" width="4" height="4"/>'),
      Buffer.from('<?xml-stylesheet href="https://example.invalid/a.css"?><svg xmlns="http://www.w3.org/2000/svg"/>'),
      Buffer.from('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///private">]><svg xmlns="http://www.w3.org/2000/svg"/>'),
      wrap('<rect width="1" height="1"/>',100000,100000),
      Buffer.alloc(1024*1024+1),
      Buffer.concat([wrap('<rect/>'),Buffer.from(' '.repeat(5000)+'<script/>')]),
    ]) {
      expect(isSafeSvg(bytes)).toBe(false);
      const response=await assetResponse(new Request('vtt-asset://'+sha256Hex(bytes)),()=>Promise.resolve({bytes,mime:'image/svg+xml'}));
      expect(response.status).toBe(415);
    }
  });
});

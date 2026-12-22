import { describe, expect, it } from 'vitest';
import { rasterizeStudioSvg } from './svg-raster';

const wrap=(content:string,width=512,height=512)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+String(width)+'" height="'+String(height)+'">'+content+'</svg>');
describe('SVG de pacote',()=>{
  it('renderiza vetores e limita dimensões da saída',async()=>{
    const image=await rasterizeStudioSvg(wrap('<defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="2048" height="1024" fill="url(#g)"/>',2048,1024));
    expect(image?.readUInt32BE(16)).toBe(1024);
    expect(image?.readUInt32BE(20)).toBe(512);
  });
  it('recusa imagens, documentos ativos, recursos externos e dimensões abusivas',async()=>{
    for(const bytes of [
      wrap('<script>alert(1)</script>'),wrap('<foreignObject/>'),
      wrap('<use href="file:///private.png"/>'),wrap('<image href="https://example.invalid/a.png"/>'),
      wrap('<rect fill="url(https://example.invalid/a)" width="4" height="4"/>'),
      Buffer.from('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///private">]><svg xmlns="http://www.w3.org/2000/svg"/>'),
      wrap('<rect width="1" height="1"/>',100000,100000),
      Buffer.alloc(1024*1024+1),
    ]) expect(await rasterizeStudioSvg(bytes)).toBeUndefined();
  });
});

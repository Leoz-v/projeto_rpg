import { expect, it } from 'vitest';
import { ContentRecordSchema } from '../../shared/protocol';
import { campaignArtworkLookup } from './presentation';
const image = 'a'.repeat(64), fallback = 'b'.repeat(64);
const record = ContentRecordSchema.parse({id:'00000000-0000-4000-8000-000000000001',kind:'item',status:'published',revision:1,artwork:image,definition:{id:'homebrew_item',name:'Item',kind:'gear'}});
it('prefers approved published native artwork, not a draft or a matching unrelated kind',()=>{
  const lookup=campaignArtworkLookup({[record.id]:record},()=>({image:fallback}));
  expect(lookup('item','homebrew_item')).toEqual({image});
  expect(lookup('feat','homebrew_item')).toEqual({image:fallback});
  expect(campaignArtworkLookup({[record.id]:{...record,status:'draft'}},()=>({image:fallback}))('item','homebrew_item')).toEqual({image:fallback});
});

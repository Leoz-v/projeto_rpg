import {describe,it,expect} from 'vitest';
import {reorderDefinition,activityOrderGroup,advancementOrderGroup,ACTIVITY_ORDER_MIME,ADVANCEMENT_ORDER_MIME} from './sheets/item/definition-order';
describe('definition ordering',()=>{
 it('keeps facility order slots fixed and preserves all references',()=>{
   const a={id:'a',type:'forward',forwardTargetId:'b'},fixed={id:'order',type:'order'},b={id:'b',type:'attack'};
   const rows=[a,fixed,b];
   expect(reorderDefinition(rows,'b','a','before',activityOrderGroup)).toEqual([b,fixed,a]);
   expect(reorderDefinition(rows,'order','b','after',activityOrderGroup)).toBeUndefined();
   expect(reorderDefinition(rows,'a','b','before',activityOrderGroup)).toBeUndefined();
 });
 it('only reorders within a valid advancement level',()=>{
   const a={id:'a',level:1},b={id:'b',level:2},c={id:'c',level:1};
   expect(reorderDefinition([a,b,c],'c','a','before',advancementOrderGroup)).toEqual([c,b,a]);
   expect(reorderDefinition([a,b,c],'a','b','after',advancementOrderGroup)).toBeUndefined();
   expect(reorderDefinition([a,a,c],'c','a','before',advancementOrderGroup)).toBeUndefined();
   expect(reorderDefinition([{id:'',level:1},a,c],'c','a','before',advancementOrderGroup)).toBeUndefined();
   expect(ACTIVITY_ORDER_MIME).not.toBe(ADVANCEMENT_ORDER_MIME);
 });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const budgets={
  "styles/components/create-menu.css": {
    "hex": 0,
    "functions": 0,
    "important": 5
  },
  "styles/pages/weekly-calendar.css": {
    "hex": 18,
    "functions": 11,
    "important": 65
  }
};

// A deliberately small initial scope: extend only after a component is reviewed.
// This lexical check is a guardrail, not a CSS parser or a visual test.
for(const [path,budget] of Object.entries(budgets))test('design tokens: no new raw colours or overrides in '+path,()=>{
  const css=read(path).replace(/\/\*[\s\S]*?\*\//g,'');
  const actual={hex:(css.match(/#[0-9a-f]{3,8}(?![\w-])/gi)||[]).length,functions:(css.match(/\b(?:rgba?|hsla?)\(/gi)||[]).length,important:(css.match(/!\s*important\b/gi)||[]).length};
  for(const key of Object.keys(budget))assert.ok(actual[key]<=budget[key],key+': '+actual[key]+' > '+budget[key]+' in '+path+'; use a design token or document an explicit exception');
});

test('semantic dimensions preserve the established design values',()=>{
  const css=read('styles/tokens.css');
  for(const [name,value] of Object.entries({'radius-button':'4px','radius-filter':'6px','radius-status':'7px','radius-card':'10px','control-height':'38px','control-height-touch':'40px'}))assert.ok(css.includes('--em-'+name+': '+value+';'),name);
});

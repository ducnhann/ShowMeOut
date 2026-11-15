import test from 'node:test';
import assert from 'node:assert/strict';
import {portalPage} from '../apps/retailer-portal/view.ts';
import {acceptedCatalogStatus,emptyCatalogStatus} from './fixtures/retailer-status.ts';

test('the workspace fills the window beside the sidebar instead of stopping at a fixed width',()=>{
  const html=portalPage('/',undefined,{},{state:'connected',fields:[]},acceptedCatalogStatus);
  const main=/\bmain\{[^}]*\}/.exec(html)?.[0];
  assert(main,'the main column is styled');
  assert(!/max-width/.test(main),'no fixed cap: '+main);
  assert.match(main,/width:100%/);
  // The sidebar keeps its own column, so "full width" means the rest of the row, not the whole page.
  assert.match(html,/\.shell\{display:grid;grid-template-columns:232px 1fr/);
});

for(const route of ['/','/catalog']){
  test(route+' unavailable source retains truthful prior import history',()=>{
    const html=portalPage(route,undefined,{},{state:'unavailable',fields:[]},acceptedCatalogStatus);
    assert.match(html,/>unavailable</);assert.match(html,/The provisioned source is not ready/);
    assert.match(html,/Generation 1/);assert.match(html,/1 accepted · 2 quarantined in last import/);
    assert(!html.includes('No import has been reported as successful.'));
    assert(!html.includes('No catalog has been accepted yet.'));
  });
  test(route+' initial unavailable source leaves empty history with the accepted-catalog section',()=>{
    for(const state of ['unavailable','not_configured']){
      const html=portalPage(route,undefined,{},{state,fields:[]},emptyCatalogStatus);
      assert.match(html,/The provisioned source is not ready/);assert.match(html,/No catalog has been accepted yet\./);
      assert(!html.includes('No import has been reported as successful.'));
      assert(!html.includes('Generation 1'));
    }
  });
}

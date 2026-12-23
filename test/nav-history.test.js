const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'public/app/nav.js'), 'utf8');
function fixture() {
  const url = {pathname:'/',search:'',hash:'#/services-buyer',href:'/#/services-buyer'};
  const entries = [{sov:1,module:'services-buyer',id:null,overlay:null,depth:1}];
  let cursor = 0;
  let detail = null;
  let onPop;
  let canRender;
  const history = {
    get state() { return entries[cursor]; },
    replaceState(value) { entries[cursor] = value; },
    pushState(value) { entries.splice(++cursor, Infinity, value); },
    back() { if (cursor > 0) { cursor--; onPop(); } },
    forward() { if (cursor + 1 < entries.length) { cursor++; onPop(); } }
  };
  const app = {
    activeModule: 'services-buyer',
    closeDetailView() { detail = null; },
    openDetailView(id) { detail = id; nav.overlayOpened('detail', {type:'listing',id}); },
    openLoadDetail(id, guard) { canRender = guard; }
  };
  const nav = vm.runInNewContext(src + '\nNav;', {
    App:app, history, location:url,
    document:{querySelector:s=>s==='#detail-panel.active' && detail,addEventListener(){}},
    window:{addEventListener:(name,fn)=>{if(name==='popstate') onPop=fn;}}
  });
  return {app, nav, history, detail:()=>detail, guard:()=>canRender};
}
test('back closes public listing and forward restores the same listing', () => {
  const f = fixture();
  f.app.openDetailView('listing-1');
  assert.equal(f.history.state.overlay,'detail');
  f.history.back();
  assert.equal(f.detail(),null);
  f.history.forward();
  assert.equal(f.detail(),'listing-1');
  assert.equal(f.history.state.depth,2);
});
test('explicit dismiss closes synchronously before native history responds', () => {
  const f = fixture();
  f.app.openDetailView('listing-1');
  f.history.back = () => {};
  f.nav.dismiss('detail', () => f.app.closeDetailView());
  assert.equal(f.detail(),null);
});
test('load Forward uses a guard against async reopening after another Back', () => {
  const f = fixture();
  f.nav.overlayOpened('detail',{type:'load',id:'load-1'});
  f.history.back();
  f.history.forward();
  assert.equal(f.guard()(),true);
  f.history.back();
  assert.equal(f.guard()(),false);
});
test('backdrop uses a single event path rather than an inline raw close', () => {
  const astro = fs.readFileSync(path.join(root,'src/pages/index.astro'),'utf8');
  const app = fs.readFileSync(path.join(root,'public/app.js'),'utf8');
  assert.match(astro, /<div class="detail-overlay" id="detail-overlay"><\/div>/);
  assert.match(app,/if \(e.target === detailOverlay\) App.dismissDetailView\(\)/);
});

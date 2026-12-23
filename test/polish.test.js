const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync('src/pages/index.astro','utf8');
const home=fs.readFileSync('public/app/home.js','utf8');
const css=fs.readFileSync('public/marketplace.css','utf8');
const beta=fs.readFileSync('src/pages/beta.astro','utf8');
test('calendar and economy board have a shared Back control',()=>{
 for(const id of ['calendar','transportation-class']){
  const block=html.split('id="mod-'+id+'"')[1].split('</header>')[0];
  assert.match(block,/class="back-btn"[^>]+onclick="App.back\(\)"/);
 }
});
test('closed drawer is inert initially and toggles accurately',()=>{
 assert.match(html,/id="hamburger-drawer" inert aria-hidden="true"/);
 assert.match(home,/drawer.inert = false/);
 assert.match(home,/drawer.inert = true/);
});
test('market and service browse use compact responsive grid',()=>{
 assert.match(css,/#mod-services-buyer .listing-card, #mod-service-providers .listing-card \{display:grid; grid-template-columns:clamp\(88px,25%,148px\) minmax\(0,1fr\)/);
});
test('services excludes cash and future Market pilot copy is explicit',()=>{
 const form=html.split('id="mod-create-service"')[1].split('</form>')[0];
 assert.doesNotMatch(form,/service-cash|data-fee-calc|payment protection/);
 assert.match(form,/does not book services or process payments/);
 assert.match(beta,/free, invite-only Bakersfield Market pilot/);
 assert.match(beta,/No checkout or seller charges/i);
});

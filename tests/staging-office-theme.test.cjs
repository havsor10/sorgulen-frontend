const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {PALETTE_FILES,transformCss,paletteCss}=require("../tools/office-theme.cjs");
const mode=fs.readFileSync("admin/office-theme-mode.js","utf8");
function theme(page,search="",stored="full"){const root={dataset:{}};vm.runInNewContext(mode,{location:{pathname:"/admin/"+page,search},URLSearchParams,localStorage:{getItem:()=>stored},document:{documentElement:root}});return root.dataset.adminTheme;}
test("office pages light; field, snow and fullscreen workflows keep dark fallback",()=>{
 for(const p of ["oppdrag.html","kunder.html","fakturaer.html","fiken.html","lager.html","kundeportal.html","innboks.html","admin-dashboard.html","ai-studio.html","login.html"])assert.equal(theme(p),"office",p);
 for(const p of ["felt.html","broyting.html","felt-enterprise-20261128.html","oversikt.html","arbeidsoversikt-v3.html"])assert.equal(theme(p),undefined,p);
 assert.equal(theme("oppdrag.html","?from=field"),undefined);
 assert.equal(theme("faktura-ny.html","?from=snow"),undefined);
 assert.equal(theme("kundeportal.html","?fullscreen=1"),undefined);
 assert.equal(theme("kunde.html","","field"),undefined);
 assert.equal(theme("hjem.html","","field"),"office");
});
test("palette compilation preserves selectors, layout, hidden state and original dark values",()=>{
 const t=new Map(),out=transformCss('.card{background:#15191f;color:#f3f5f7;border:1px solid #2a3039;display:grid;gap:12px}.hidden{display:none!important}#fff{background:url("data:image/svg+xml,#123456")}/* color:#ffffff */',t);
 assert.match(out,/background:var\(--sg-office-bg-15191f,#15191f\)/);
 assert.match(out,/color:var\(--sg-office-text-f3f5f7,#f3f5f7\)/);
 assert.match(out,/display:grid;gap:12px/);
 assert.match(out,/\.hidden\{display:none!important\}/);
 assert.match(out,/#fff\{background:url\("data:image\/svg\+xml,#123456"\)\}/);
 assert.match(paletteCss(t),/html\[data-admin-theme=office\]:not\(\.portal-fullscreen\)/);
 assert.equal(t.get("--sg-office-text-f3f5f7"),"#192938");
 assert.ok(!PALETTE_FILES.has("felt.css"));assert.ok(!PALETTE_FILES.has("broyting.css"));assert.ok(!PALETTE_FILES.has("kundeportal-fullscreen.css"));
});
test("common office palette includes every office module and preserves established script contracts",()=>{
 for(const file of ["admin-shell.css","admin-pages.css","fiken.css","innboks.css","lager.css","kundeportal.css","order-board.css","home-working-cards.css","ai-studio.css","autopilot.css","varslinger.css","utleie-bestillinger.css","operations.css"])assert.ok(PALETTE_FILES.has(file),file);
 const css=fs.readFileSync("admin/office-workspace.css","utf8"),shell=fs.readFileSync("admin/admin-shell.js","utf8"),build=fs.readFileSync("tools/build-staging.cjs","utf8");
 assert.match(css,/--admin-bg:#f3f5f7/);assert.match(css,/--admin-text:#192938/);assert.match(css,/\.enterprise-side\{background:#172332/);
 assert.match(shell,/office-context-nav/);assert.match(shell,/officeGroups/);assert.match(shell,/adminMoreButton/);assert.match(shell,/SorgulenAdminShell/);
 assert.match(build,/office-palette\.css/);assert.match(build,/office-workspace\.css/);assert.match(build,/office-theme-mode\.js/);
});
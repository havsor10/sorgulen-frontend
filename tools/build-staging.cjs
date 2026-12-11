// Isolated staging copy: do not connect to production resources.
const fs = require("node:fs");
const path = require("node:path");
const { PALETTE_FILES, transformCss, paletteCss } = require("./office-theme.cjs");
const root = path.resolve(__dirname, "..");
const { execFileSync } = require("node:child_process");
for (const name of ["booking.js","min-jobb.js","admin/broyting.js","admin/felt.js","admin/admin-shell.js","admin/enterprise.js","admin/enterprise-model.js","admin/case-reference.js","admin/office-theme-mode.js","tools/office-theme.cjs","admin/project-control.js","admin/operations-ledger.js","admin/lager.js","admin/field-command-panel.js","admin/kundeportal-fullscreen.js"]) {
  execFileSync(process.execPath, ["--check", path.join(root, name)], { stdio: "inherit" });
}
execFileSync(process.execPath, ["--test","tests/staging-snow.test.cjs","tests/staging-enterprise.test.cjs","tests/staging-full-admin.test.cjs","tests/staging-case-reference.test.cjs","tests/staging-workspace.test.cjs","tests/staging-office-theme.test.cjs","tests/staging-project-control.test.cjs","tests/staging-operations-ledger.test.cjs","tests/staging-field-command-panel.test.cjs"], { cwd: root, stdio: "inherit" });

const out = path.join(root, "staging-dist");
const TEST_ORIGIN = "https://sorgulen-testmiljo.onrender.com";
const TEST_API = "https://sorgulen-test-api.onrender.com";
const { createHash } = require("node:crypto");
function stagingServiceId(key) {
  return createHash("sha256").update("sorgulen-staging-default-service:" + key).digest("hex").slice(0,24);
}
// Only a display fallback. All availability checks and bookings still require
// the isolated backend to confirm capacity and persist the order.
const stagingServiceCatalog = [
  { _id: stagingServiceId("broyting"), key: "broyting", name: "Brøyting", bookable: true, active: true, priceText: "350 kr oppmøte + 650 kr/time" },
  { _id: stagingServiceId("dekkskift"), key: "dekkskift", name: "Dekkskift", bookable: true, active: true, priceText: "450 kr" }
];
const excluded = new Set([".git", ".github", "node_modules", "staging-dist", "tests"]);
const networkCsp = "connect-src 'self' " + TEST_API + "; form-action 'self'; base-uri 'self';";
const meta = '<meta name="robots" content="noindex,nofollow,noarchive">\n<meta http-equiv="Content-Security-Policy" content="' + networkCsp + '">';
const warning = '<div role="status" style="position:sticky;top:0;z-index:2147483647;background:#9a2d11;color:white;padding:11px;text-align:center;font:700 15px/1.4 system-ui,sans-serif">TESTMILJØ – berre testdata. Ikkje bruk ekte kundeopplysningar. <a href="/admin/login.html" style="color:white;text-decoration:underline">Testadmin</a></div>';
const config = '// Separate staging: no real Firebase, tokens or production API.\n' +
'window.FB_CONFIG={apiKey:"",authDomain:"test.invalid",projectId:"sorgulen-staging-disabled"};\n' +
'window.APP_ACCESS_TOKEN="sorgulen-staging-only";\n' +
'window.CONFIG={API_BASE_URL:"' + TEST_API + '/api"};\n' +
'window.STAGING_SERVICE_CATALOG=' + JSON.stringify(stagingServiceCatalog) + ';\n';
if (fs.existsSync(out)) fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let count = 0;
function copy(from, rel = "") {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (excluded.has(entry.name) || entry.name.startsWith(".env") || entry.name === "credentials.json") continue;
    const next = path.join(rel, entry.name);
    const dest = path.join(out, next);
    if (entry.isDirectory()) {
      fs.mkdirSync(dest, {recursive: true});
      copy(path.join(from, entry.name), next);
    } else if (entry.isFile()) {
      const src = path.join(from, entry.name);
      const ext = path.extname(entry.name).toLowerCase();
      if (entry.name === "config.js" && rel === "") {
        fs.writeFileSync(dest, config, "utf8");
      } else if ([".html",".js",".css",".json",".txt"].includes(ext)) {
        let code = fs.readFileSync(src, "utf8");
        // Several files bypass config.js and hardcode the live API.
        code = code.replaceAll("https://sorgulen-backend-2.onrender.com", TEST_API);
        code = code.replaceAll("https://www.sorgulen.no", TEST_ORIGIN)
                   .replaceAll("https://sorgulen.no", TEST_ORIGIN);
        if (ext === ".html") {
          if (!/<head[\s>]/i.test(code) || !/<body[\s>]/i.test(code)) {
            throw new Error("Cannot isolate HTML: " + next);
          }
          code = code.replace(/<head([^>]*)>/i, "<head$1>\n" + meta);
          code = code.replace(/<body([^>]*)>/i, "<body$1>\n" + warning);
        }
        fs.writeFileSync(dest, code, "utf8");
      } else {
        fs.copyFileSync(src, dest);
      }
      count++;
    }
  }
}
copy(root);
// Design layer is applied to every admin page in staging only. A hash versions
// shared CSS and local scripts so old Safari caches cannot mix layouts and code.
const adminDir=path.join(out,"admin");
// Only the staging output is compiled. All original dark colors remain as
// fallback values when office theme is not active.
const officeTones=new Map();
for(const name of PALETTE_FILES){
 const file=path.join(adminDir,name);
 if(!fs.existsSync(file))continue;
 fs.writeFileSync(file,transformCss(fs.readFileSync(file,"utf8"),officeTones),"utf8");
}
fs.writeFileSync(path.join(adminDir,"office-palette.css"),paletteCss(officeTones),"utf8");
const cssHashes=new Map(fs.readdirSync(adminDir).filter(n=>n.endsWith(".css")).map(n=>[n,createHash("sha256").update(fs.readFileSync(path.join(adminDir,n))).digest("hex").slice(0,12)]));
// Cache-bust CSS dynamically loaded by existing modules too.
for(const name of fs.readdirSync(adminDir).filter(n=>n.endsWith(".js"))){
 const file=path.join(adminDir,name);let js=fs.readFileSync(file,"utf8");
 js=js.replace(/(["'])([\w.-]+\.css)(?:\?[^"'\n]*)?\1/g,(full,q,asset)=>cssHashes.has(asset)?q+asset+"?v="+cssHashes.get(asset)+q:full);
 fs.writeFileSync(file,js,"utf8");
}
const officeModeHash=createHash("sha256").update(fs.readFileSync(path.join(adminDir,"office-theme-mode.js"))).digest("hex").slice(0,12);
console.log("Office palette compiled:",officeTones.size,"conditional colors; dark field fallbacks preserved");
const unifiedCss=fs.readFileSync(path.join(adminDir,"enterprise-unified.css"));
const uiHash=createHash("sha256").update(unifiedCss).digest("hex").slice(0,12);
const enterpriseCssHash=createHash("sha256").update(fs.readFileSync(path.join(adminDir,"enterprise.css"))).digest("hex").slice(0,12);
let adminPageCount=0;
for(const name of fs.readdirSync(adminDir).filter(n=>n.endsWith(".html"))){
  const file=path.join(adminDir,name);
  let html=fs.readFileSync(file,"utf8");
  const section=name.slice(0,-5);
  html=html.replace(/<head([^>]*)>/i,'<head$1>\n<script src="office-theme-mode.js?v='+officeModeHash+'"></script>');
  html=html.replace(/href="enterprise\.css(?:\?[^"]*)?"/g,'href="enterprise.css?v='+enterpriseCssHash+'"');
  html=html.replace(/<\/head>/i,'<script src="case-reference.js"></script>\n</head>');
  if(!/<\/head>/i.test(html)||!/<body[\s>]/i.test(html))throw new Error("Invalid admin HTML: "+name);
  html=html.replace(/<body(?=[\s>])/i,'<body data-admin-redesign="'+section+'"');
  html=html.replace(/<\/head>/i,'<link rel="stylesheet" href="enterprise-unified.css?v='+uiHash+'">\n</head>');
  html=html.replace(/(<script\b[^>]*\bsrc=")([^"]+)(")/gi,(full,before,src,after)=>{
    if(!/^(?:\.\.\/)?[\w.-]+\.js(?:\?[^"]*)?$/.test(src))return full;
    const rel=src.split("?")[0];const asset=path.resolve(adminDir,rel);
    if(!fs.existsSync(asset))return full;
    const hash=createHash("sha256").update(fs.readFileSync(asset)).digest("hex").slice(0,12);
    return before+rel+"?v="+hash+after;
  });
  html=html.replace(/<\/head>/i,'<link rel="stylesheet" href="office-palette.css">\n<link rel="stylesheet" href="office-workspace.css">\n</head>');
  html=html.replace(/(<link\b[^>]*\bhref=")([\w.-]+\.css)(?:\?[^"]*)?(")/gi,(full,before,asset,after)=>cssHashes.has(asset)?before+asset+"?v="+cssHashes.get(asset)+after:full);
  fs.writeFileSync(file,html,"utf8");
  if(!html.includes('enterprise-unified.css?v='+uiHash))throw new Error("Missing unified design: "+name);
  adminPageCount++;
}
if(adminPageCount<27)throw new Error("Unexpected missing admin pages: "+adminPageCount);
console.log("Unified enterprise design applied to",adminPageCount,"admin HTML pages");
// Immutable preview entry aliases are built from the same pages, not a second
// implementation. This makes cache troubleshooting possible without changing
// the canonical admin routes or API configuration.
for(const page of ["felt","broyting","oversikt"]){
  fs.copyFileSync(path.join(adminDir,page+".html"),path.join(adminDir,page+"-enterprise-20261128.html"));
}
fs.copyFileSync(path.join(adminDir,"oversikt.html"),path.join(adminDir,"arbeidsoversikt-v3.html"));
fs.copyFileSync(path.join(adminDir,"oversikt.html"),path.join(adminDir,"arbeidsoversikt-v4.html"));
fs.copyFileSync(path.join(adminDir,"oversikt.html"),path.join(adminDir,"arbeidsoversikt-v5.html"));
fs.copyFileSync(path.join(adminDir,"oversikt.html"),path.join(adminDir,"arbeidsoversikt-v5-1.html"));
fs.copyFileSync(path.join(adminDir,"oversikt.html"),path.join(adminDir,"arbeidsoversikt-v6.html"));
fs.copyFileSync(path.join(adminDir,"felt.html"),path.join(adminDir,"felt-v7.html"));
fs.copyFileSync(path.join(adminDir,"felt.html"),path.join(adminDir,"felt-v8.html"));
// Bust Safari/browser script caches whenever the staging booking code changes.
// Only the isolated copy is modified; production HTML stays untouched.
const bookingHash = createHash("sha256")
  .update(fs.readFileSync(path.join(out,"booking.js")))
  .update(fs.readFileSync(path.join(out,"config.js")))
  .digest("hex").slice(0,12);
const bookingPagePath = path.join(out,"booking.html");
let bookingPage = fs.readFileSync(bookingPagePath,"utf8");
for (const script of ["config.js","booking.js"]) {
  const oldTag = '<script src="' + script + '"></script>';
  if (!bookingPage.includes(oldTag)) throw new Error("Missing script include: " + script);
  bookingPage = bookingPage.replace(oldTag, '<script src="' + script + '?v=' + bookingHash + '"></script>');
}
fs.writeFileSync(bookingPagePath, bookingPage, "utf8");
for (const rel of ["index.html","booking.html","admin/login.html","admin/broyting.html"]) {
  if (!fs.existsSync(path.join(out,rel))) throw new Error("Missing " + rel);
}
const settings = fs.readFileSync(path.join(out,"config.js"),"utf8");
if (settings.includes("sorgulen-backend-2") || settings.includes("sorgulen-industriservice.firebaseapp.com"))
  throw new Error("Live config accidentally copied");
console.log("Staging site built:", count, "files; no production API.");


// Regression guard: public service-card destinations must exist in the build.
const homeHtml = fs.readFileSync(path.join(out, "index.html"), "utf8");
for (const rel of ["tjenester/broyting-pris-info.html", "tjenester/takrennevask-pris-info.html", "tjenester/dunkvask-pris-info.html"]) {
  if (!homeHtml.includes('href="' + rel + '"')) throw new Error("Missing service-card link: " + rel);
  if (!fs.existsSync(path.join(out, rel))) throw new Error("Broken service-card link: " + rel);
}
console.log("Service-card destination regression checks passed.");

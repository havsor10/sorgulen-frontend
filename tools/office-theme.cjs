"use strict";
// Staging compiler: preserve original CSS as the default, and add conditional
// office palette tokens. Only color declarations change, never layout or visibility.
const PALETTE_FILES=new Set(["admin.css","admin-shell.css","admin-pages.css","ai-guide.css","ai-studio.css","ai-universal.css","autopilot.css","customer-ledger-ui.css","fiken.css","hjem.css","home-active-customers.css","home-attention.css","home-project-link.css","home-working-cards.css","innboks.css","kundeportal.css","kundeportal-corrections.css","kundeportal-mobile.css","kundeportal-polish.css","kundeportal-publish.css","lager.css","nettside.css","operations.css","order-board.css","utleie-bestillinger.css","varslinger.css","work-order-ai.css","work-order-field.css"]);
function hexRGB(hex){const h=hex.slice(1);if(h.length===3)return h.split("").map(x=>parseInt(x+x,16));if(h.length!==6)return null;return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16));}
function info([r,g,b]){
 const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;
 let h=0;if(delta){h=max===r?((g-b)/delta+6)%6:max===g?(b-r)/delta+2:(r-g)/delta+4;h*=60;}
 const sat=max===0?0:delta/max,light=(r*.2126+g*.7152+b*.0722)/255;
 // Very dark blue-grey is neutral, not an informational status.
 const semantic=sat>.26&&delta>=24;
 const family=!semantic?"neutral":h<16||h>=340?"red":h<65?"amber":h<174?"green":h<260?"blue":"purple";
 return {light,family,sat};
}
const fg={red:"#a42e2e",amber:"#795015",green:"#176348",blue:"#245c8f",purple:"#684d91"};
const bg={red:"#fbe7e5",amber:"#fff1d8",green:"#e3f2e9",blue:"#e7f0fa",purple:"#f1ebf8"};
const borders={red:"#d5a4a4",amber:"#d9bc84",green:"#a6c9b6",blue:"#b6cce0",purple:"#c9b9dd"};
function roleFor(p){
 if(p==="color"||p==="caret-color"||p==="text-decoration-color")return "text";
 if(/^background(?:-color|-image)?$/.test(p))return "bg";
 if(/^border(?:-(?:top|right|bottom|left|block|inline)(?:-color)?|-color)?$/.test(p)||p==="outline"||p==="outline-color")return "border";
 if(p.startsWith("--")){
  if(/^--admin-/.test(p))return null;
  if(/(?:bg|background|panel|surface|card|chip)$/.test(p)||/-bg-/.test(p))return "bg";
  if(/(?:line|border|stroke)$/.test(p))return "border";
  if(/(?:text|muted|color|ink|accent|danger|warn|red|orange|blue|green|success|subtle|foreground)$/.test(p))return "text";
 }
 return null;
}
function lightHex(value,role){
 const rgb=hexRGB(value);if(!rgb)return null;
 const {light,family,sat}=info(rgb);
 if(role==="text"){
  if(light<.27)return value; // preserve already-dark labels
  if(family!=="neutral"&&sat>.26)return fg[family];
  return light>.78?"#192938":"#526477";
 }
 if(role==="bg"){
  if(light>.82)return value;
  if(light>.57&&sat>.32)return value; // bright action fills and indicator dots
  if(family!=="neutral"&&sat>.42)return bg[family];
  return light<.14?"#ffffff":light<.35?"#edf2f5":"#e4ebf0";
 }
 if(light>.82&&family==="neutral")return value;
 return family==="neutral"?"#d8e0e6":borders[family];
}
function lightRGBA(value,role){
 const m=value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
 if(!m)return null;
 const rgb=m.slice(1,4).map(Number),alpha=m[4]===undefined?1:Number(m[4]);
 if(rgb.some(x=>x>255)||alpha<0||alpha>1)return null;
 if(alpha<.4){
  if(rgb.every(x=>x>=225))return "rgba(25,41,56,"+alpha+")";
  return value;
 }
 // Keep black scrims/backdrops intact. Other opaque colored surfaces can use
 // the light palette; dark text is not brightened.
 if(role==="bg"&&rgb.every(x=>x<=18))return value;
 const hex="#"+rgb.map(x=>x.toString(16).padStart(2,"0")).join("");
 const next=lightHex(hex,role);
 if(!next||next===hex)return value;
 if(alpha===1)return next;
 const out=hexRGB(next);return out?"rgba("+out.join(",")+","+alpha+")":next;
}
function transformCss(css,tones=new Map()){
 // This matches declaration values only. Skip comments and string/URL data.
 const token=/#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-f])/gi;
 const rgba=/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)/gi;
 function replaceColor(value,role){
  const next=value.startsWith("#")?lightHex(value,role):lightRGBA(value,role);
  if(!next||next.toLowerCase()===value.toLowerCase())return value;
  const key="--sg-office-"+role+"-"+value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  tones.set(key,next);return "var("+key+","+value+")";
 }
 return css.replace(/\/\*[\s\S]*?\*\/|(^|[;{])(\s*)([\w-]+)(\s*:\s*)([^;{}]+)/gm,(whole,start,space,property,colon,value)=>{
  if(property===undefined)return whole;
  const role=roleFor(property.toLowerCase());
  if(!role||/url\s*\(|["']/.test(value))return whole;
  // Replace hex and rgb in one pass so generated fallback values are not
  // processed twice. CSS custom properties supply the original dark fallback.
  const converted=value.replace(new RegExp(rgba.source+"|"+token.source,"gi"),v=>replaceColor(v,role));
  return start+space+property+colon+converted;
 });
}
function paletteCss(tones){
 return "html[data-admin-theme=office]:not(.portal-fullscreen){\n"+[...tones.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,v])=>k+":"+v+";").join("\n")+"\n}\n";
}
module.exports={PALETTE_FILES,transformCss,paletteCss,lightHex,roleFor};
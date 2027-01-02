import fs from "node:fs";const d="C:/Users/Hi/AppData/Local/Temp/claude/s/683312950219/scratchpad/radio-"
const [a,b]=["before","after"].map(x=>JSON.parse(fs.readFileSync(d+x+".json","utf8")));const t={};let n=0
for(const k in a){if(!b[k]){console.log("no",k);continue}if(a[k].length!==b[k].length)console.log("len",k,a[k].length,b[k].length)
 a[k].forEach(([c,s],i)=>{const o=b[k][i];if(!o)return;for(const p in s)if(s[p]!==o[1][p]){n++;const key=c.slice(0,60)+" "+p+": "+s[p].slice(0,50)+" -> "+String(o[1][p]).slice(0,50);(t[key]??=new Set()).add(k)}})}
console.log("differences",n);for(const k of Object.keys(t).slice(0,30))console.log(k,"|",[...t[k]].slice(0,2).join(" "))
console.log([...new Set(Object.keys(a).map(k=>k.split(",")[0]))].join(" "))

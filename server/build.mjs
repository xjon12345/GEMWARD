// Builds worker.js: game rules taken from ../index.html (the current game) + the API code in src/.
import fs from 'fs';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const blocks=[...html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const first=blocks.findIndex(b=>b.includes('GEMWARD balance.js'));
const pets=blocks.findIndex(b=>b.includes('/* Shared companion rules.'));
if(first<0||pets<0)throw Error('rule scripts not found in index.html');
const appStart=blocks[pets].search(/'use strict';\s*const \{Game,TOWERS/);
const rules=[...blocks.slice(first,first+13),blocks[pets].slice(0,appStart<0?undefined:appStart)].join('\n;\n');
if(/document\.|data:image/.test(rules))throw Error('UI code leaked into rules');
const release=Number((html.match(/CURRENT_RELEASE=(\d+)/)||[])[1]||52);
const src=f=>fs.readFileSync(new URL('./src/'+f,import.meta.url),'utf8');
const code='const RELEASE_VERSION='+release+';\n'+rules+'\n'+['online','accounts','cloud','pets','redeem','redeem-admin','audit','inventory','index'].map(f=>src(f+'.js')).join('\n');
fs.writeFileSync(new URL('./worker.js',import.meta.url),code);
console.log('worker.js',(code.length/1024).toFixed(0)+' KB, release',release);

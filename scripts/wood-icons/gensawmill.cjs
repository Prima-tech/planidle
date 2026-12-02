// Sprite de la «Mesa de leñador» (34×25): la mesa de trabajo sin martillo, con un tronco
// tumbado y un serrucho encima. Uso: node gensawmill.cjs  → src/assets/sprites/stations/sawmill.png
const {PNG}=require('../../node_modules/pngjs');const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','..','src','assets','sprites','stations');
const I=PNG.sync.read(fs.readFileSync(path.join(root,'workbench.png')));
const C={a:'19141b',b:'cd8343',c:'fbcc78',d:'af6c3e',e:'e79e4f',f:'9a5f3c',g:'885438',h:'f2ad58',i:'472b22',j:'bbbabc',k:'85848b',l:'78767d',m:'f9f9f9',n:'4c484f',o:'8d4e26',p:'633e2e'};
const set=(x,y,k)=>{if(k==='.'||x<0||y<0||x>=I.width||y>=I.height)return;const c=C[k],i=(y*I.width+x)*4;I.data[i]=parseInt(c.slice(0,2),16);I.data[i+1]=parseInt(c.slice(2,4),16);I.data[i+2]=parseInt(c.slice(4,6),16);I.data[i+3]=255};
// 1) fuera el martillo: se repinta el tablero en esa zona (las juntas de las tablas, en su color)
for(let y=2;y<=14;y++)for(let x=18;x<=28;x++)set(x,y,(y===5||y===10)?'i':((x+y)%5===0?'b':'d'));
// 2) tronco tumbado (corte claro a la izquierda)
['.aaaaaaaaaaaaa.',
 'acchaoooffooffa',
 'acecaoooooooooa',
 'acecaoopooopooa',
 'ahccapppppppppa',
 '.aaaaaaaaaaaaa.'].forEach((row,dy)=>[...row].forEach((k,dx)=>set(3+dx,7+dy,k)));
// 3) serrucho: mango de madera arriba a la derecha y hoja en diagonal con dientes
for(let k=0;k<=8;k++){const x=27-k,y=5+k;set(x,y-1,'a');set(x,y,'m');set(x+1,y,'j');set(x+1,y+1,'j');set(x,y+1,k%2?'n':'l');set(x-1,y+1,'a')}
set(18,14,'a');set(19,14,'a');
['.aaa.','aoeoa','aoooa','.aaa.'].forEach((row,dy)=>[...row].forEach((k,dx)=>set(27+dx,2+dy,k)));
fs.writeFileSync(path.join(root,'sawmill.png'),PNG.sync.write(I));console.log('sawmill.png',I.width+'x'+I.height);

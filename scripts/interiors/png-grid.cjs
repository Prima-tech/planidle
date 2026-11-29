// Amplía un PNG ×K con rejilla magenta cada 16 px (y cian cada 80): para leer celdas y armar la rejilla de colisión.
// Uso: node scripts/interiors/png-grid.cjs <entrada.png> <salida.png> [K=3]
const fs=require('fs');const {PNG}=require('pngjs');
const [,,inp,out,k='3']=process.argv;const K=+k;const s=PNG.sync.read(fs.readFileSync(inp));
const o=new PNG({width:s.width*K,height:s.height*K});
for(let y=0;y<o.height;y++)for(let x=0;x<o.width;x++){const si=(((y/K)|0)*s.width+((x/K)|0))*4,di=(y*o.width+x)*4;
let r=s.data[si],g=s.data[si+1],b=s.data[si+2];
if(((x/K)|0)%16===0||((y/K)|0)%16===0){r=255;g=0;b=255;}
if(((x/K)|0)%80===0&&((x/K)|0)>0||((y/K)|0)%80===0&&((y/K)|0)>0){r=0;g=255;b=255;}
o.data[di]=r;o.data[di+1]=g;o.data[di+2]=b;o.data[di+3]=255;}
fs.writeFileSync(out,PNG.sync.write(o));

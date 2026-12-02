// node sheet.cjs <dir> <out.png> [cols=8] [scale=3] — hoja de contacto, orden numérico por nombre
const {PNG}=require('C:/Users/vlodo/apps/idle/node_modules/pngjs');const fs=require('fs'),path=require('path');
const [,,dir,out,colsA,scaleA]=process.argv;const cols=+(colsA||8),K=+(scaleA||3);
const num=s=>+(s.match(/(\d+)(?=\D*$)/)||[0,0])[1];
const files=fs.readdirSync(dir).filter(f=>/\.png$/i.test(f)).sort((a,b)=>num(a)-num(b)||a.localeCompare(b));
const st=+(process.env.START||0),ct=+(process.env.COUNT||1e9);files.splice(0,st);files.length=Math.min(files.length,ct);const imgs=files.map(f=>PNG.sync.read(fs.readFileSync(path.join(dir,f))));
const cw=Math.max(...imgs.map(i=>i.width)),ch=Math.max(...imgs.map(i=>i.height));
const G=4,rows=Math.ceil(imgs.length/cols),W=cols*(cw*K+G)+G,H=rows*(ch*K+G)+G;
const o=new PNG({width:W,height:H});
for(let i=0;i<W*H;i++){o.data[i*4]=154;o.data[i*4+1]=99;o.data[i*4+2]=54;o.data[i*4+3]=255}
imgs.forEach((im,n)=>{const ox=G+(n%cols)*(cw*K+G),oy=G+Math.floor(n/cols)*(ch*K+G);
 for(let y=0;y<ch*K;y++)for(let x=0;x<cw*K;x++){const d=((oy+y)*W+ox+x)*4;let r=89,g=68,b=52;
  const sx=x/K|0,sy=y/K|0;if(sx<im.width&&sy<im.height){const s=(sy*im.width+sx)*4,a=im.data[s+3]/255;r=r*(1-a)+im.data[s]*a;g=g*(1-a)+im.data[s+1]*a;b=b*(1-a)+im.data[s+2]*a}
  o.data[d]=r;o.data[d+1]=g;o.data[d+2]=b;o.data[d+3]=255}});
fs.writeFileSync(out,PNG.sync.write(o));console.log(path.basename(out),files.length,'iconos',cw+'x'+ch,'→',W+'x'+H,'| primero',files[0],'último',files[files.length-1]);

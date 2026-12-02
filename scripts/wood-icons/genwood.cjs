// Iconos de madera «cute» 32×32 dibujados a mano por código (pixel art): tabla, tablones y atado, en 8 tiers.
const {PNG}=require('C:/Users/vlodo/apps/idle/node_modules/pngjs');const fs=require('fs');
const hex=h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)];
function hsl([r,g,b]){r/=255;g/=255;b/=255;const M=Math.max(r,g,b),m=Math.min(r,g,b),l=(M+m)/2;let h=0,s=0;if(M!==m){const d=M-m;s=l>.5?d/(2-M-m):d/(M+m);h=M===r?(g-b)/d+(g<b?6:0):M===g?(b-r)/d+2:(r-g)/d+4;h/=6}return [h,s,l]}
function rgb([h,s,l]){const f=(p,q,t)=>{t=(t+1)%1;return t<1/6?p+(q-p)*6*t:t<.5?q:t<2/3?p+(q-p)*(2/3-t)*6:p};if(!s)return [l*255,l*255,l*255].map(Math.round);const q=l<.5?l*(1+s):l+s-l*s,p=2*l-q;return [f(p,q,h+1/3),f(p,q,h),f(p,q,h-1/3)].map(v=>Math.round(v*255))}
// paleta base (roble) y tiers = giro de tono / saturación / luz
const BASE={top:'#e3a55c',grain:'#b56f31',hi:'#ffdfa6',end:'#f7d39a',ring:'#c5843f',side:'#a05f27',sideD:'#74431a',out:'#33190a',rope:'#f1e3b8',ropeD:'#b89f66'};
const TIERS=[ // [nombre, giro de tono (0..1), sat ×, luz +]
 ['roble',0,1,0],['pino',0.035,0.9,0.07],['nogal',-0.012,0.95,-0.15],['cerezo',-0.075,1.1,-0.03],
 ['azul',0.52,1,-0.02],['morado',0.69,0.95,-0.03],['jade',0.37,0.95,-0.04],['dorado',0.055,1.6,0.03]];
const pal=(t)=>{const [,dh,ds,dl]=TIERS[t];const o={};for(const k in BASE){let [h,s,l]=hsl(hex(BASE[k]));if(k!=='rope'&&k!=='ropeD'){h=(h+dh+1)%1;s=Math.min(1,s*ds);l=Math.max(0,Math.min(1,l+dl*(k==='out'?0.4:1)))}o[k]=rgb([h,s,l])}return o};
function canvas(){const d=new Uint8ClampedArray(32*32*4);return {d,
 px(x,y,c){x=Math.round(x);y=Math.round(y);if(x<0||y<0||x>31||y>31)return;const i=(y*32+x)*4;d[i]=c[0];d[i+1]=c[1];d[i+2]=c[2];d[i+3]=255},
 a(x,y){return x<0||y<0||x>31||y>31?0:d[(y*32+x)*4+3]},
 poly(pts,c){for(let y=0;y<32;y++)for(let x=0;x<32;x++){let ins=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const [xi,yi]=pts[i],[xj,yj]=pts[j];if((yi>y+.01)!==(yj>y+.01)&&x+.01<(xj-xi)*(y+.01-yi)/(yj-yi)+xi)ins=!ins}if(ins)this.px(x,y,c)}},
 line(x0,y0,x1,y1,c){x0=Math.round(x0);y0=Math.round(y0);x1=Math.round(x1);y1=Math.round(y1);const dx=Math.abs(x1-x0),dy=Math.abs(y1-y0),sx=x0<x1?1:-1,sy=y0<y1?1:-1;let e=dx-dy;for(;;){this.px(x0,y0,c);if(x0===x1&&y0===y1)break;const e2=2*e;if(e2>-dy){e-=dy;x0+=sx}if(e2<dx){e+=dx;y0+=sy}}},
 outline(c){const add=[];for(let y=0;y<32;y++)for(let x=0;x<32;x++)if(!this.a(x,y)&&(this.a(x-1,y)||this.a(x+1,y)||this.a(x,y-1)||this.a(x,y+1)))add.push([x,y]);add.forEach(([x,y])=>this.px(x,y,c))}}}
// tabla isométrica: u = a lo largo (2,-1), v = a lo ancho (2,1); th = grosor
function plank(c,P,ox,oy,len,wid,th,opt={}){const u=[2,-1],v=[2,1];
 const p0=[ox,oy],p1=[ox+u[0]*len,oy+u[1]*len],p2=[p1[0]+v[0]*wid,p1[1]+v[1]*wid],p3=[ox+v[0]*wid,oy+v[1]*wid];
 c.poly([p3,p2,[p2[0],p2[1]+th],[p3[0],p3[1]+th]],P.side);            // canto largo
 c.poly([p0,p3,[p3[0],p3[1]+th],[p0[0],p0[1]+th]],P.end);              // testa (corte)
 c.poly([p0,p1,p2,p3],P.top);                                           // cara de arriba
 // sombra bajo el canto y aristas
 c.line(p3[0],p3[1]+th-1,p2[0]-1,p2[1]+th-1,P.sideD);
 c.line(p0[0],p0[1],p3[0]-1,p3[1],P.hi);                                // arista testa/cara
 c.line(p3[0],p3[1],p2[0]-1,p2[1],P.sideD);c.line(p3[0],p3[1]+1,p3[0],p3[1]+th-1,P.sideD);                             // arista cara/canto
 // vetas a lo largo
 for(const k of (opt.grain||[wid*0.45])){const a=[ox+v[0]*k+2,oy+v[1]*k-1],b=[p1[0]+v[0]*k-2,p1[1]+v[1]*k+1];c.line(a[0],a[1],b[0],b[1],P.grain)}
 // brillo cerca del borde de arriba
 const h0=[ox+u[0]*len*0.55+1,oy+u[1]*len*0.55+1];c.line(h0[0],h0[1],h0[0]+u[0]*len*0.3,h0[1]+u[1]*len*0.3,P.hi);
 // anillo en la testa
 const cx=(p0[0]+p3[0])/2,cy=(p0[1]+p3[1])/2+th/2;if(th>=4){c.px(cx,cy,P.ring);c.px(cx-1,cy,P.ring);c.px(cx,cy-1,P.ring);c.px(cx-2,cy-1,P.ring)}
 if(opt.knot){const k=[ox+u[0]*len*0.3+v[0]*wid*0.5,oy+u[1]*len*0.3+v[1]*wid*0.5];c.px(k[0],k[1],P.side);c.px(k[0]+1,k[1],P.side)}
 return {p0,p1,p2,p3}}
// tronco tumbado: cuerpo = cápsula de A (punta de delante, con el corte) a B; r = radio
function log(c,P,ax,ay,bx,by,r){const dx=bx-ax,dy=by-ay,L=Math.hypot(dx,dy),nx=-dy/L,ny=dx/L; // normal (hacia abajo-derecha)
 const seg=(x,y)=>{let t=((x-ax)*dx+(y-ay)*dy)/(L*L);t=Math.max(0,Math.min(1,t));const qx=ax+dx*t,qy=ay+dy*t;return {d:Math.hypot(x-qx,y-qy),s:(x-qx)*nx+(y-qy)*ny,t}};
 for(let y=0;y<32;y++)for(let x=0;x<32;x++){const {d}=seg(x,y);if(d<=r+1.15)c.px(x,y,P.out)}          // silueta (separa troncos)
 for(let y=0;y<32;y++)for(let x=0;x<32;x++){const {d,s,t}=seg(x,y);if(d>r+.15)continue;
  let col=s<-r*0.45?P.grain:s>r*0.4?P.sideD:P.side;
  if(Math.abs(s+r*0.1)<0.6&&((t>0.3&&t<0.5)||(t>0.68&&t<0.8)))col=P.sideD;                                // marcas de corteza
  if(s<-r*0.7&&t>0.45&&t<0.75)col=P.top;                                                                   // brillo
  c.px(x,y,col)}
 for(let y=0;y<32;y++)for(let x=0;x<32;x++){const d=Math.hypot(x-ax,y-ay);if(d>r+.15)continue;           // corte con anillos
  c.px(x,y,d>r-0.9?P.ring:d>r-2.1?P.end:d>r-3.1&&r>=5?P.ring:P.end)}
 c.px(ax,ay,P.ring);c.px(ax-1,ay-2,P.hi)}
const DRAW={
 tabla(c,P){plank(c,P,3,17,8,5,6,{grain:[1.3,2.6,3.9],knot:true})},
 tablones(c,P){plank(c,P,1,21,8,5,4,{grain:[2.2,3.8]});plank(c,P,4,15,8,5,4,{grain:[1.3,2.6,3.9],knot:true})},
 monton(c,P){plank(c,P,1,20,7,3,5,{grain:[1.5]});plank(c,P,9,24,7,3,5,{grain:[1.5]});plank(c,P,6,15,7,3,5,{grain:[1.5],knot:true})},
 tronco(c,P){log(c,P,10,20,23,12,6)},
 troncos(c,P){log(c,P,13,24,25,17,4.5);log(c,P,7,17,20,9,4.5)},
 pila(c,P){log(c,P,7,24,19,18,4);log(c,P,17,25,27,20,4);log(c,P,12,16,23,10,4)},
};
const out=process.argv[2];
for(const kind of Object.keys(DRAW))for(let t=0;t<8;t++){const c=canvas(),P=pal(t);DRAW[kind](c,P);if(!/^(tronco|pila)/.test(kind))c.outline(P.out);   // los troncos ya traen su contorno
 const png=new PNG({width:32,height:32});png.data=Buffer.from(c.d);fs.writeFileSync(`${out}/${kind}_t${t+1}.png`,PNG.sync.write(png))}
console.log('ok');

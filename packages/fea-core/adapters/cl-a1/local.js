// fea-core adapter for CL-A1 (N, mm, MPa). Ported from 3D_Converters main aec1e39,
// converters/engineering-calculations/supports/cl-a1/local-continuum.mjs; see SOURCE_MANIFEST.json.
import {fail} from '../../src/errors.js';
import {material,shape,stress} from '../../src/elements/q4-plane.js';
import {jacobiPcg as solveCG} from '../../src/linear-solve/jacobi-pcg.js';
// Independent rectangular local strip, fixed root and consistent tip tractions.
// N, mm, MPa. No implicit connection to assembly or assumed ear/weld topology.
export function validateLocal(c){
 const e=[];for(const k of ['length','depth','width','E','nu','Fx','Fy','M','nx','ny'])if(!Number.isFinite(c[k]))e.push(k+' required');
 if(e.length)return e;
 if(!['ear','web','weld'].includes(c.region))e.push('Select local region');
 if(!(c.length>0&&c.depth>0&&c.width>0&&c.E>0&&c.nu>-1&&c.nu<.5))e.push('Require positive geometry/E and −1 < ν < 0.5');
 if(!['stress','strain'].includes(c.mode))e.push('Select plane stress or plane strain');
 if(!Number.isInteger(c.nx)||c.nx<4||c.nx>160||!Number.isInteger(c.ny)||c.ny<2||c.ny>32)e.push('Mesh: 4–160 along length, 2–32 across depth');
 if(c.limit!=null&&!(Number.isFinite(c.limit)&&c.limit>0))e.push('Optional elastic equivalent-stress criterion must be positive');return e;
}
export function solveLocal(c){
 const errors=validateLocal(c);if(errors.length)fail(errors.join('; '),'CL_A1_REFUSED');
 const {length:L,depth:h,width:b,nx,ny,Fx,Fy,M}=c,D=material(c),A=b*h,I=b*h**3/12,g=1/Math.sqrt(3),gauss=[[-g,-g],[g,-g],[g,g],[-g,g]],nodes=[],elements=[];
 const id=(i,j)=>i*(ny+1)+j;for(let i=0;i<=nx;i++)for(let j=0;j<=ny;j++)nodes.push([L*i/nx,h*(j/ny-.5)]);
 const n=nodes.length*2,rows=Array.from({length:n},()=>new Map()),f=new Float64Array(n),fixed=new Set();
 for(let j=0;j<=ny;j++){fixed.add(2*id(0,j));fixed.add(2*id(0,j)+1);}
 for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){
  const ids=[id(i,j),id(i+1,j),id(i+1,j+1),id(i,j+1)],xy=ids.map(k=>nodes[k]),dofs=ids.flatMap(k=>[2*k,2*k+1]);elements.push(ids);
  for(const [x,y] of gauss){const {B,det}=shape(x,y,xy);for(let a=0;a<8;a++)for(let q=0;q<8;q++){
   const k=b*det*(B[0][a]*(D[0]*B[0][q]+D[1]*B[1][q])+B[1][a]*(D[1]*B[0][q]+D[2]*B[1][q])+D[3]*B[2][a]*B[2][q]);const row=rows[dofs[a]],col=dofs[q];row.set(col,(row.get(col)||0)+k);
  }}
 }
 // End traction integrates exactly to signed Fx,Fy and M about the end centroid.
 // Positive M counterclockwise means negative axial traction at positive y.
 for(let j=0;j<ny;j++){const a=id(nx,j),q=id(nx,j+1),ya=nodes[a][1],yb=nodes[q][1],det=(yb-ya)/2;for(const xi of [-g,g]){
  const N=[(1-xi)/2,(1+xi)/2],y=N[0]*ya+N[1]*yb,tx=Fx/A-M*y/I,ty=1.5*Fy/A*(1-(2*y/h)**2);for(const [k,v] of [[a,N[0]],[q,N[1]]]){f[2*k]+=b*det*v*tx;f[2*k+1]+=b*det*v*ty;}
 }}
 const sol=solveCG(rows,f,fixed),u=sol.x;let rx=0,ry=0,rm=0,energy=0,work=0;
 for(let i=0;i<n;i++){let ku=0;for(const [j,v] of rows[i])ku+=v*u[j];const r=ku-f[i],[x,y]=nodes[i>>1];if(fixed.has(i)){if(i%2){ry+=r;rm+=x*r;}else{rx+=r;rm-=y*r;}}energy+=u[i]*ku/2;work+=u[i]*f[i];}
 const samples=[],cellStress=[];let maxDisp=0;for(let i=0;i<nodes.length;i++)maxDisp=Math.max(maxDisp,Math.hypot(u[2*i],u[2*i+1]));
 for(const ids of elements){const xy=ids.map(k=>nodes[k]),ue=ids.flatMap(k=>[u[2*k],u[2*k+1]]);let avg=0;for(const [xi,eta] of gauss){const {B}=shape(xi,eta,xy),[sx,sy,txy]=stress(B,ue,D),N=[(1-xi)*(1-eta),(1+xi)*(1-eta),(1+xi)*(1+eta),(1-xi)*(1+eta)].map(v=>v/4),x=N.reduce((s,v,i)=>s+v*xy[i][0],0),y=N.reduce((s,v,i)=>s+v*xy[i][1],0),sz=c.mode==='strain'?c.nu*(sx+sy):0,vm=Math.sqrt(((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)/2+3*txy*txy);samples.push({x,y,sx,sy,txy,sz,vm});avg+=vm/4;}cellStress.push(avg);}
 const tip=[];for(let j=0;j<=ny;j++)tip.push([u[2*id(nx,j)],u[2*id(nx,j)+1],j===0||j===ny?.5:1]);const tipMean=[0,1].map(k=>tip.reduce((s,v)=>s+v[k]*v[2],0)/ny);
 const peakVM=Math.max(...samples.map(q=>q.vm));
 return {schema:'CL-A1.FEA03.strip.v1',nodes,elements,u:Array.from(u),cellStress,samples,tipMean,maxDisp,peakVM,area:A,inertia:I,reactions:[rx,ry,rm],balance:[rx+Fx,ry+Fy,rm+Fy*L+M],energy,work,residual:sol.residual,iterations:sol.iterations,elasticRatio:c.limit?peakVM/c.limit:null,reference:{rootMoment:M+Fy*L,rootElasticBending:Math.abs(M+Fy*L)*h/(2*I),axial:Fx/A,beamTipY:c.mode==='stress'?(Fy*L**3/3+M*L**2/2)/(c.E*I):null},limitation:'Fixed-root rectangular local strip with consistent end traction; no actual bolt hole, curved ear, gusset topology, weld junction, contact or crack geometry. Root/corner peak stress can be mesh-sensitive. Elastic reference only.'};
}

// fea-core adapter for CL-A1 (N, mm, MPa). Ported from 3D_Converters main aec1e39,
// converters/engineering-calculations/supports/cl-a1/continuum-fea.mjs; see SOURCE_MANIFEST.json.
import {fail} from '../../src/errors.js';
import {material,shape,stress} from '../../src/elements/q4-plane.js';
import {jacobiPcg as solveCG} from '../../src/linear-solve/jacobi-pcg.js';
// Closed annulus only; prescribed uniform pressure, no contact/preload transfer.
const finite=Number.isFinite;
export function validateAnnulus(c){
 const e=[];for(const k of ['ri','ro','E','nu','pi','po','nt','nr'])if(typeof c[k]!=='number'||!finite(c[k]))e.push(k+' required');
 if(e.length)return e;
 if(!(c.ri>0&&c.ro>c.ri))e.push('Require 0 < inner radius < outer radius');
 if(!(c.E>0&&c.nu>-1&&c.nu<.5))e.push('Require E > 0 and −1 < ν < 0.5');
 if(c.pi<0||c.po<0)e.push('Pressures must be nonnegative');
 if(!['stress','strain'].includes(c.mode))e.push('Select plane stress or plane strain');
 if(!Number.isInteger(c.nt)||c.nt<16||c.nt>256||c.nt%4||!Number.isInteger(c.nr)||c.nr<1||c.nr>24)e.push('Mesh: circumferential 16–256 (multiple of 4), radial 1–24');
 return e;
}
export function solveAnnulus(c){
 const errors=validateAnnulus(c);if(errors.length)fail(errors.join('; '),'CL_A1_REFUSED');
 const {ri,ro,nt,nr}=c,D=material(c),nodes=[],elements=[],g=1/Math.sqrt(3),gauss=[[-g,-g],[g,-g],[g,g],[-g,g]];
 const id=(i,j)=>i*nt+(j+nt)%nt;
 for(let i=0;i<=nr;i++)for(let j=0;j<nt;j++){const r=ri+(ro-ri)*i/nr,a=j*2*Math.PI/nt;nodes.push([r*Math.cos(a),r*Math.sin(a)]);}
 const n=nodes.length*2,rows=Array.from({length:n},()=>new Map()),f=new Float64Array(n);
 for(let i=0;i<nr;i++)for(let j=0;j<nt;j++){
  const ids=[id(i,j),id(i+1,j),id(i+1,j+1),id(i,j+1)],xy=ids.map(k=>nodes[k]),dofs=ids.flatMap(k=>[2*k,2*k+1]);elements.push(ids);
  for(const [x,y] of gauss){const {B,det}=shape(x,y,xy);for(let a=0;a<8;a++)for(let b=0;b<8;b++){const k=det*(B[0][a]*(D[0]*B[0][b]+D[1]*B[1][b])+B[1][a]*(D[1]*B[0][b]+D[2]*B[1][b])+D[3]*B[2][a]*B[2][b]);const row=rows[dofs[a]],col=dofs[b];row.set(col,(row.get(col)||0)+k);}}
 }
 // Consistent normal traction on polygonal edges, per unit axial thickness.
 for(const [i,pr,sign] of [[0,c.pi,1],[nr,c.po,-1]])for(let j=0;j<nt;j++){const a=id(i,j),b=id(i,j+1),dx=nodes[b][0]-nodes[a][0],dy=nodes[b][1]-nodes[a][1];for(const k of [a,b]){f[2*k]+=sign*pr*dy/2;f[2*k+1]-=sign*pr*dx/2;}}
 // Three scalar constraints remove rigid modes; radial analytical solution satisfies them.
 const fixed=new Set([1,2*id(0,nt/2)+1,2*id(0,nt/4)]),sol=solveCG(rows,f,fixed),u=sol.x;
 let rx=0,ry=0,rm=0,energy=0,work=0,maxConstraintReaction=0;for(let i=0;i<n;i++){let ku=0;for(const [j,v] of rows[i])ku+=v*u[j];const r=ku-f[i];if(fixed.has(i)){maxConstraintReaction=Math.max(maxConstraintReaction,Math.abs(r));if(i%2){ry+=r;rm+=nodes[i>>1][0]*r;}else{rx+=r;rm-=nodes[i>>1][1]*r;}}energy+=u[i]*ku/2;work+=u[i]*f[i];}
 const samples=[],cellStress=[];let maxDisp=0;for(let k=0;k<nodes.length;k++)maxDisp=Math.max(maxDisp,Math.hypot(u[2*k],u[2*k+1]));
 for(const ids of elements){const xy=ids.map(k=>nodes[k]),ue=ids.flatMap(k=>[u[2*k],u[2*k+1]]);let avg=0;for(const [x,y] of gauss){const {B}=shape(x,y,xy),[sx,sy,txy]=stress(B,ue,D),N=[(1-x)*(1-y),(1+x)*(1-y),(1+x)*(1+y),(1-x)*(1+y)].map(v=>v/4),X=N.reduce((s,v,i)=>s+v*xy[i][0],0),Y=N.reduce((s,v,i)=>s+v*xy[i][1],0),r=Math.hypot(X,Y),a=X/r,b=Y/r,sr=a*a*sx+b*b*sy+2*a*b*txy,st=b*b*sx+a*a*sy-2*a*b*txy,sz=c.mode==='strain'?c.nu*(sx+sy):0,vm=Math.sqrt(((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)/2+3*txy*txy);samples.push({r,sr,st,sz,vm});avg+=vm/4;}cellStress.push(avg);}
 const radial=i=>Array.from({length:nt},(_,j)=>{const k=id(i,j),[x,y]=nodes[k];return (u[2*k]*x+u[2*k+1]*y)/Math.hypot(x,y);}).reduce((s,v)=>s+v,0)/nt;
 return {schema:'CL-A1.FEA01.result.v1',nodes,elements,u:Array.from(u),cellStress,samples,innerDisplacement:radial(0),outerDisplacement:radial(nr),maxDisp,peakVM:Math.max(...samples.map(s=>s.vm)),iterations:sol.iterations,residual:sol.residual,energy,work,reactions:[rx,ry,rm],maxConstraintReaction};
}

// A self-contained worker program derived from the same production functions (no duplicate solver).

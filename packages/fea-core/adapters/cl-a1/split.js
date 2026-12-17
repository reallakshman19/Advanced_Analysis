// fea-core adapter for CL-A1 (N, mm, MPa). Ported from 3D_Converters main aec1e39,
// converters/engineering-calculations/supports/cl-a1/split-continuum.mjs; see SOURCE_MANIFEST.json.
import {fail} from '../../src/errors.js';
import {material,shape,stress} from '../../src/elements/q4-plane.js';
import {jacobiPcg as solveCG} from '../../src/linear-solve/jacobi-pcg.js';
import {solveAnnulus,validateAnnulus} from './annulus.js';
// Independent 2D continuum split ring. Boundary force is explicitly prescribed,
// distributed over the cut face, not a predicted installed bolt force or ear stress.
export function validateSplit(c){
 const e=[];for(const k of ['ri','ro','width','E','nu','pi','po','fRight','fLeft','nt','nr'])if(!Number.isFinite(c[k]))e.push(k+' required');
 if(e.length)return e;
 if(!(c.ri>0&&c.ro>c.ri&&c.width>0))e.push('Positive radii in order and axial width required');
 if(!(c.E>0&&c.nu>-1&&c.nu<.5))e.push('Invalid elastic constants');
 if(c.pi<0||c.po<0)e.push('Pressure must be nonnegative');
 if(!['stress','strain'].includes(c.mode))e.push('Select plane stress or strain');
 if(!['uniform','inverse-square'].includes(c.profile))e.push('Select cut-face traction profile');
 if(c.profile==='inverse-square'&&(!Number.isFinite(c.betaRight)||!Number.isFinite(c.betaLeft)))e.push('Both inverse-square coefficients required');
 if(!Number.isInteger(c.nt)||c.nt<8||c.nt>128||c.nt%2||!Number.isInteger(c.nr)||c.nr<1||c.nr>24)e.push('Half-ring mesh: even 8–128 angular, 1–24 radial');
 if(!['free-fit','explicit-pipe'].includes(c.pipeMode))e.push('Select pipe representation');
 if(c.pipeMode==='explicit-pipe'){
  const p=pipeCase(c);e.push(...validateAnnulus(p).map(s=>'Pipe: '+s));
 }
 return e;
}
function pipeCase(c){return {ri:c.pipeRi,ro:c.pipeRo,E:c.pipeE,nu:c.pipeNu,pi:c.pipePi,po:c.pipePo,nt:c.nt*2,nr:c.pipeNr,mode:c.mode};}
function half(c,side){
 const {ri,ro,width,nt,nr}=c,D=material(c),nodes=[],elements=[],g=1/Math.sqrt(3),gauss=[[-g,-g],[g,-g],[g,g],[-g,g]],id=(i,j)=>i*(nt+1)+j;
 const start=side===0?0:Math.PI;
 for(let i=0;i<=nr;i++)for(let j=0;j<=nt;j++){const r=ri+(ro-ri)*i/nr,a=start+j*Math.PI/nt;nodes.push([r*Math.cos(a),r*Math.sin(a)]);}
 const n=nodes.length*2,rows=Array.from({length:n},()=>new Map()),f=new Float64Array(n);
 for(let i=0;i<nr;i++)for(let j=0;j<nt;j++){
  const ids=[id(i,j),id(i+1,j),id(i+1,j+1),id(i,j+1)],xy=ids.map(k=>nodes[k]),dofs=ids.flatMap(k=>[2*k,2*k+1]);elements.push(ids);
  for(const [x,y] of gauss){const {B,det}=shape(x,y,xy);for(let a=0;a<8;a++)for(let b=0;b<8;b++){const k=width*det*(B[0][a]*(D[0]*B[0][b]+D[1]*B[1][b])+B[1][a]*(D[1]*B[0][b]+D[2]*B[1][b])+D[3]*B[2][a]*B[2][b]);const row=rows[dofs[a]],col=dofs[b];row.set(col,(row.get(col)||0)+k);}}
 }
 for(const [i,pr,sign] of [[0,c.pi,1],[nr,c.po,-1]])for(let j=0;j<nt;j++){const a=id(i,j),b=id(i,j+1),dx=nodes[b][0]-nodes[a][0],dy=nodes[b][1]-nodes[a][1];for(const k of [a,b]){f[2*k]+=width*sign*pr*dy/2;f[2*k+1]-=width*sign*pr*dx/2;}}
 const interfaces=[];
 for(const [j,physical] of [[0,side===0?'Right':'Left'],[nt,side===0?'Left':'Right']]){
  const F=c['f'+physical],beta=c.profile==='inverse-square'?c['beta'+physical]:0,mean=F/(width*(ro-ri)),constant=mean-beta/(ri*ro),a=start+j*Math.PI/nt,sign=j===0?-1:1,tx=-sign*Math.sin(a),ty=sign*Math.cos(a);let resultant=0,moment=0;
  for(let i=0;i<nr;i++){
   const r0=ri+(ro-ri)*i/nr,r1=ri+(ro-ri)*(i+1)/nr,h=r1-r0,I=constant*h+beta*(1/r0-1/r1),J=constant*h/2+beta*(Math.log(r1/r0)+r0/r1-1)/h;
   for(const [k,v] of [[id(i,j),width*(I-J)],[id(i+1,j),width*J]]){f[2*k]+=tx*v;f[2*k+1]+=ty*v;resultant+=v;moment+=(nodes[k][0]*ty-nodes[k][1]*tx)*v;}
  }interfaces.push({side:physical,requested:F,applied:resultant,moment,vector:[tx*resultant,ty*resultant]});
 }
 // Pin and roller remove rigid modes. They are real reaction ports for an
 // unbalanced prescribed boundary case, never concealed as free equilibrium.
 const fixed=new Set([0,1,2*id(0,nt)+1]),sol=solveCG(rows,f,fixed),u=sol.x;
 let reaction=[0,0,0],applied=[0,0,0],work=0,energy=0,maxReaction=0;for(let i=0;i<n;i++){let ku=0;for(const [j,v] of rows[i])ku+=v*u[j];const r=ku-f[i],k=i>>1,m=i%2?nodes[k][0]:-nodes[k][1];applied[i%2]+=f[i];applied[2]+=m*f[i];if(fixed.has(i)){reaction[i%2]+=r;reaction[2]+=m*r;maxReaction=Math.max(maxReaction,Math.abs(r));}work+=u[i]*f[i];energy+=u[i]*ku/2;}
 const samples=[],cellStress=[];let maxDisp=0;for(let k=0;k<nodes.length;k++)maxDisp=Math.max(maxDisp,Math.hypot(u[2*k],u[2*k+1]));
 for(const ids of elements){const xy=ids.map(k=>nodes[k]),ue=ids.flatMap(k=>[u[2*k],u[2*k+1]]);let avg=0;for(const [x,y] of gauss){const {B}=shape(x,y,xy),[sx,sy,txy]=stress(B,ue,D),N=[(1-x)*(1-y),(1+x)*(1-y),(1+x)*(1+y),(1-x)*(1+y)].map(v=>v/4),X=N.reduce((s,v,i)=>s+v*xy[i][0],0),Y=N.reduce((s,v,i)=>s+v*xy[i][1],0),r=Math.hypot(X,Y),a=X/r,b=Y/r,sr=a*a*sx+b*b*sy+2*a*b*txy,st=b*b*sx+a*a*sy-2*a*b*txy,sz=c.mode==='strain'?c.nu*(sx+sy):0,vm=Math.sqrt(((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)/2+3*txy*txy);samples.push({r,sr,st,sz,vm});avg+=vm/4;}cellStress.push(avg);}
 const radialChange=Array.from({length:nt+1},(_,j)=>{const k=id(0,j),l=id(nr,j),a=nodes[k][0]/ri,b=nodes[k][1]/ri;return (u[2*l]-u[2*k])*a+(u[2*l+1]-u[2*k+1])*b;}).reduce((s,v)=>s+v,0)/(nt+1);
 return {nodes,elements,u:Array.from(u),samples,cellStress,interfaces,applied,reaction,maxReaction,radialChange,maxDisp,peakVM:Math.max(...samples.map(s=>s.vm)),work,energy,residual:sol.residual,iterations:sol.iterations};
}
export function solveSplit(c){const errors=validateSplit(c);if(errors.length)fail(errors.join('; '),'CL_A1_REFUSED');const halves=[half(c,0),half(c,1)],pipe=c.pipeMode==='explicit-pipe'?solveAnnulus(pipeCase(c)):null;return {schema:'CL-A1.FEA02A.result.v1',halves,pipe,initialGap:pipe?c.ri-c.pipeRo:null,warnings:pipe&&c.ri<c.pipeRo?['Initial geometric interference: independent boundary solve only; no interference/contact stress is solved.']:[],scope:'Independent prescribed boundary fields; no contact, bolt compatibility, ear geometry or slip.'};}
// Single-source worker: the exact production functions also run in the worker.

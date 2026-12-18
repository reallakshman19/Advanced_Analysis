// fea-core adapter for CL-A1 (N, mm, MPa). Ported from 3D_Converters main aec1e39,
// converters/engineering-calculations/supports/cl-a1/pin-contact.mjs; see SOURCE_MANIFEST.json.
import {fail} from '../../src/errors.js';
import {pinForceEquilibrium} from './pin-force-control.js';
import {material,shape} from '../../src/elements/q4-plane.js';
// Explicit small-displacement frictionless normal contact. Reuses Q4 plate stiffness
// and the same elasticity primitives for a separately deformable annular pin.
// A symmetric band factorization reuses the exact elastic operator for active-set compliances.
export function ringFactor(rows,fixed,nt){
 const n=rows.length,order=[],map=new Int32Array(n).fill(-1),angles=[0];for(let j=1;j<nt;j++){const k=j%2?(j+1)/2:nt-j/2;angles.push(k);}
 for(let r=0;r<n/(2*nt);r++)for(const a of angles)for(let k=0;k<2;k++){const i=2*(r*nt+a)+k;if(!fixed.has(i)){map[i]=order.length;order.push(i);}}
 let w=0;for(const i of order)for(const j of rows[i].keys())if(map[j]>=0)w=Math.max(w,Math.abs(map[i]-map[j]));const m=order.length,s=w+1,L=new Float64Array(m*s);
 for(let i=0;i<m;i++)for(const [j,v] of rows[order[i]])if(map[j]>=0&&map[j]<=i)L[i*s+i-map[j]]=v;
 for(let i=0;i<m;i++){const a=i*s;for(let j=Math.max(0,i-w);j<i;j++){const b=j*s;let v=L[a+i-j];for(let k=Math.max(0,i-w);k<j;k++)v-=L[a+i-k]*L[b+j-k];L[a+i-j]=v/L[b];}let d=L[a];for(let k=1;k<=Math.min(i,w);k++)d-=L[a+k]**2;if(!(d>0))fail('Nonpositive elastic band pivot','CL_A1_REFUSED');L[a]=Math.sqrt(d);}
 return {solve(f){const x=new Float64Array(m);for(let i=0;i<m;i++){let v=f[order[i]],a=i*s;for(let k=1;k<=Math.min(i,w);k++)v-=L[a+k]*x[i-k];x[i]=v/L[a];}for(let i=m-1;i>=0;i--){let v=x[i];for(let k=1;k<=Math.min(m-1-i,w);k++)v-=L[(i+k)*s+k]*x[i+k];x[i]=v/L[i*s];}const u=new Float64Array(n);for(let i=0;i<m;i++)u[order[i]]=x[i];return u;},bandwidth:w};
}
export function pinElasticRows(c,plate,normal){
 const nt=normal.length,nr=c.pinMesh,R=c.holeRadius-c.clearance,nodes=[],elements=[],fixed=new Set(),D=material({...c,E:c.pinE,nu:c.pinNu}),g=1/Math.sqrt(3),id=(i,j)=>i*nt+(j+nt)%nt;
 for(let i=0;i<=nr;i++)for(const [nx,ny] of normal){const r=R*(c.pinCoreFraction+(1-c.pinCoreFraction)*i/nr);nodes.push([c.holeX+r*nx,c.holeY+r*ny]);}
 const rows=Array.from({length:nodes.length*2},()=>new Map());for(let j=0;j<nt;j++){fixed.add(2*j);fixed.add(2*j+1);}
 for(let i=0;i<nr;i++)for(let j=0;j<nt;j++){const ids=[id(i,j),id(i+1,j),id(i+1,j+1),id(i,j+1)],xy=ids.map(k=>nodes[k]),dof=ids.flatMap(k=>[2*k,2*k+1]);elements.push(ids);for(const x of [-g,g])for(const y of [-g,g]){const {B,det}=shape(x,y,xy);if(!(det>0))fail('Invalid pin Jacobian','CL_A1_REFUSED');for(let a=0;a<8;a++)for(let k=0;k<8;k++){const v=c.width*det*(B[0][a]*(D[0]*B[0][k]+D[1]*B[1][k])+B[1][a]*(D[1]*B[0][k]+D[2]*B[1][k])+D[3]*B[2][a]*B[2][k]),row=rows[dof[a]],col=dof[k];row.set(col,(row.get(col)||0)+v);}}}
 return {rows,nodes,elements,fixed,contact:normal.map((_,j)=>id(nr,j))};
}
// Solve principal system for positive contact reactions, with exact constraint removal.
export function contactPrincipal(columns,active,g0){
 const n=active.length,A=active.map(i=>active.map(j=>(columns.get(i)[j]+columns.get(j)[i])/2)),x=active.map(i=>-g0[i]);
 for(let i=0;i<n;i++){for(let j=0;j<i;j++){let v=A[i][j];for(let k=0;k<j;k++)v-=A[i][k]*A[j][k];A[i][j]=v/A[j][j];}let v=A[i][i];for(let k=0;k<i;k++)v-=A[i][k]**2;if(!(v>0))fail('Nonpositive contact compliance','CL_A1_REFUSED');A[i][i]=Math.sqrt(v);}
 for(let i=0;i<n;i++){for(let j=0;j<i;j++)x[i]-=A[i][j]*x[j];x[i]/=A[i][i];}for(let i=n-1;i>=0;i--){for(let j=i+1;j<n;j++)x[i]-=A[j][i]*x[j];x[i]/=A[i][i];}return x;
}
export function solvePinContact(c,mesh,rows,f,fixed){
 const ids=mesh.holeEdges.map(e=>e[0]),n=ids.length,normal=ids.map(i=>[(mesh.nodes[i][0]-c.holeX)/c.holeRadius,(mesh.nodes[i][1]-c.holeY)/c.holeRadius]),pin=pinElasticRows(c,mesh,normal),P=ringFactor(rows,fixed,n),B=ringFactor(pin.rows,pin.fixed,n),u0=P.solve(f),angle=c.bearingAngle*Math.PI/180,shift=c.pinControl==='force'?[0,0]:[c.pinTravel*Math.cos(angle),c.pinTravel*Math.sin(angle)],project=(u,j,i)=>normal[j][0]*u[2*i]+normal[j][1]*u[2*i+1],g0=ids.map((i,j)=>c.clearance-normal[j][0]*shift[0]-normal[j][1]*shift[1]+project(u0,j,i)),columns=new Map(),active=[],q=new Float64Array(n);
 function load(j){const fp=new Float64Array(f.length),fb=new Float64Array(pin.rows.length);for(let k=0;k<2;k++){fp[2*ids[j]+k]=normal[j][k];fb[2*pin.contact[j]+k]=normal[j][k];}const up=P.solve(fp),ub=B.solve(fb);return Float64Array.from(ids,(i,k)=>project(up,k,i)+project(ub,k,pin.contact[k]));}
 function gap(){return g0.map((v,i)=>v+active.reduce((s,j)=>s+columns.get(j)[i]*q[j],0));}
 let iterations=0,forceStudy=null;if(c.pinControl==='force'){forceStudy=pinForceEquilibrium(c,normal,g0,load,contactPrincipal);q.set(forceStudy.q);shift.splice(0,2,...forceStudy.shift);iterations=forceStudy.iterations;active.push(...forceStudy.active);}else for(;iterations<c.pinMaxUpdates;iterations++){const g=gap();let j=-1;for(let i=0;i<n;i++)if(!active.includes(i)&&g[i]<-c.pinGapTol&&(j<0||g[i]<g[j]))j=i;if(j<0)break;if(!columns.has(j))columns.set(j,load(j));active.push(j);
  for(let k=0;k<=n;k++){const z=contactPrincipal(columns,active,g0);if(z.every(v=>v>=0)){active.forEach((i,l)=>q[i]=z[l]);break;}let alpha=1;for(let l=0;l<active.length;l++)if(z[l]<0)alpha=Math.min(alpha,q[active[l]]/(q[active[l]]-z[l]));active.forEach((i,l)=>q[i]+=alpha*(z[l]-q[i]));for(let l=active.length-1;l>=0;l--)if(q[active[l]]<=0){q[active[l]]=0;active.splice(l,1);}if(k===n)fail('Contact active-set inner iteration unresolved','CL_A1_REFUSED');}
 }
 const pf=Float64Array.from(f),bf=new Float64Array(pin.rows.length);for(let j=0;j<n;j++)for(let k=0;k<2;k++){const v=q[j]*normal[j][k];pf[2*ids[j]+k]+=v;bf[2*pin.contact[j]+k]-=v;}
 const u=P.solve(pf),du=B.solve(bf),g=ids.map((i,j)=>c.clearance+project(u,j,i)-project(du,j,pin.contact[j])-normal[j][0]*shift[0]-normal[j][1]*shift[1]),force=[0,1].map(k=>q.reduce((s,v,j)=>s+v*normal[j][k],0)),residual=(K,x,f,fixed)=>{let err=0,norm=0;for(let i=0;i<x.length;i++)if(!fixed.has(i)){let v=-f[i];for(const [j,a] of K[i])v+=a*x[j];err+=v*v;norm+=f[i]*f[i];}return Math.sqrt(err)/(Math.sqrt(norm)||1);},plateResidual=residual(rows,u,pf,fixed),pinResidual=residual(pin.rows,du,bf,pin.fixed),gapMin=Math.min(...g),complementarity=Math.max(...g.map((v,j)=>Math.abs(v*q[j]))),reaction=[0,0];for(const i of pin.fixed){let v=-bf[i];for(const [j,a] of pin.rows[i])v+=a*du[j];reaction[i%2]+=v;}
 const forceResidual=forceStudy?Math.hypot(force[0]-c.pinForceX,force[1]-c.pinForceY):null;
 return {u,f:pf,residual:plateResidual,iterations,contact:{converged:gapMin>=-c.pinGapTol&&complementarity<=c.pinWorkTol&&plateResidual<1e-8&&pinResidual<1e-8&&(!forceStudy||(forceStudy.resolved&&forceResidual<=c.pinForceTol&&q.every(v=>v>=0))),...(forceStudy?{control:'force',targetForce:[c.pinForceX,c.pinForceY],forceResidual,forceStatus:forceStudy.reason,coreTranslationNonunique:forceStudy.nonunique}:{}),force,coreReaction:reaction,gapMin,complementarity,plateResidual,pinResidual,active:active.length,updates:iterations,normal,localForce:Array.from(q),gap:g,pinNodes:pin.nodes,pinElements:pin.elements,pinU:Array.from(du,(v,i)=>v+shift[i%2]),shift,bandwidth:[P.bandwidth,B.bandwidth],limitation:'Linearized frictionless radial nodal contact between elastic pin annulus and Q4 plate; '+(forceStudy?'solved core translation for prescribed force; ':'prescribed core translation; ')+'not bolt preload or actual hardware resistance.'}};
}

// fea-core adapter for CL-A1 (N, mm, MPa). Ported from 3D_Converters main aec1e39,
// converters/engineering-calculations/supports/cl-a1/pin-force-control.mjs; see SOURCE_MANIFEST.json.
import {fail} from '../../src/errors.js';
// Force-driven rigid core translations are Lagrange multipliers of the two
// resultant constraints. Minimize elastic complementary energy over q>=0.
// Active-set steps retain the prescribed resultant, without a penalty spring.
export function pinForceEquilibrium(c,normal,g0,load,principal){
 const n=normal.length,F=[c.pinForceX,c.pinForceY],q=new Float64Array(n),columns=new Map(),active=[];let shift=[0,0],iterations=0,reason='update budget exhausted';
 const add=i=>{if(!columns.has(i))columns.set(i,load(i));if(!active.includes(i))active.push(i);};
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
 const gap=()=>g0.map((v,i)=>v+active.reduce((s,j)=>s+columns.get(j)[i]*q[j],0)-dot(normal[i],shift));
 if(F[0]===0&&F[1]===0&&g0.every(v=>v>=-c.pinGapTol))return {q,shift,iterations,active,reason:'zero-force representative; free-core translation nonunique',nonunique:true,resolved:true};
 // Feasible pair enclosing the signed target. Strictly bracket an exact ray
 // when possible to initialize a rank-two active set.
 if(Math.hypot(...F)>0){let pair=null;for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){const det=cross(normal[i],normal[j]);if(Math.abs(det)<64*Number.EPSILON)continue;const a=cross(F,normal[j])/det,b=cross(normal[i],F)/det;if(a>=0&&b>=0&&(!pair||a+b<pair.sum)){pair={i,j,a,b,sum:a+b};}}if(!pair)fail('Cannot initialize signed pin force on contact normals','CL_A1_REFUSED');add(pair.i);add(pair.j);q[pair.i]=pair.a;q[pair.j]=pair.b;
 }else{add(0);add(Math.floor(n/3));add(Math.floor(2*n/3));}
 const rhsX=normal.map(x=>-x[0]),rhsY=normal.map(x=>-x[1]);
 for(;iterations<c.pinMaxUpdates;iterations++){
  // Rank-two equality KKT solve on current active set, using the existing
  // exact symmetric compliance principal factorization.
  const a=principal(columns,active,g0),x=principal(columns,active,rhsX),y=principal(columns,active,rhsY),nx=active.map(i=>normal[i][0]),ny=active.map(i=>normal[i][1]),h00=dot(nx,x),h01=(dot(nx,y)+dot(ny,x))/2,h11=dot(ny,y),det=h00*h11-h01*h01;
  if(!(det>64*Number.EPSILON*h00*h11)) {reason='contact resultant rank deficient; core translation unresolved';break;}
  const f0=F[0]-dot(nx,a),f1=F[1]-dot(ny,a),s=[(h11*f0-h01*f1)/det,(h00*f1-h01*f0)/det],z=a.map((v,k)=>v+x[k]*s[0]+y[k]*s[1]);
  let alpha=1,leave=-1;for(let k=0;k<active.length;k++)if(z[k]<0){const t=q[active[k]]/(q[active[k]]-z[k]);if(t<=alpha){alpha=t;leave=k;}}
  if(leave>=0){active.forEach((i,k)=>q[i]+=alpha*(z[k]-q[i]));q[active[leave]]=0;active.splice(leave,1);if(active.length<2){const i=active[0];let j=-1,best=64*Number.EPSILON;for(let k=0;k<n;k++)if(!active.includes(k)){const a=i==null?1:Math.abs(cross(normal[i],normal[k]));if(a>best){j=k;best=a;}}if(j<0){reason='contact rank unresolved';break;}add(j);}continue;}
  active.forEach((i,k)=>q[i]=z[k]);shift=s;const g=gap();let j=-1;for(let i=0;i<n;i++)if(!active.includes(i)&&g[i]<-c.pinGapTol&&(j<0||g[i]<g[j]))j=i;
  if(j<0){reason='force equilibrium and contact active set resolved';break;}add(j);
 }
 return {q,shift,iterations,active,reason,nonunique:false,resolved:reason==='force equilibrium and contact active set resolved'};
}

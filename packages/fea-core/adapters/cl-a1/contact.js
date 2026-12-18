// fea-core adapter for CL-A1 (N, mm, MPa). Ported from 3D_Converters main aec1e39,
// converters/engineering-calculations/supports/cl-a1/contact-continuum.mjs; see SOURCE_MANIFEST.json.
import {fail} from '../../src/errors.js';
import {material,shape,stress} from '../../src/elements/q4-plane.js';
// Guided, small-strain, 2D frictionless contact. Fixed radial normals; nodal
// penalty quadrature; tension-only distributed split springs. N, mm, MPa.
export function validateContact(c){
 const e=[];for(const k of ['ri','ro','width','E','nu','pipeRi','pipeRo','pipeE','pipeNu','pipePi','splitGap','kn','kLeft','kRight','closeLeft','closeRight','nt','nr','pipeNr'])if(!Number.isFinite(c[k]))e.push(k+' required');if(e.length)return e;
 if(!(c.ro>c.ri&&c.ri>0&&c.pipeRo>c.pipeRi&&c.pipeRi>0&&c.width>0))e.push('Positive ordered radii and width required');
 if(!(c.E>0&&c.pipeE>0&&c.nu>-1&&c.nu<.5&&c.pipeNu>-1&&c.pipeNu<.5))e.push('Invalid elastic constants');
 if(!(c.splitGap>0&&c.splitGap<2*c.ri))e.push('Explicit positive inner-edge split clearance less than clamp ID required');
 if(!(c.kn>0&&c.kLeft>0&&c.kRight>0&&c.pipePi>=0))e.push('Positive contact/bolt stiffness and nonnegative pipe pressure required');
 if(c.integration!=null&&!['nodal','segment'].includes(c.integration))e.push('Unknown normal contact integration method');
 if(!['stress','strain'].includes(c.mode))e.push('Select constitutive model');
 if(!Number.isInteger(c.nt)||c.nt<8||c.nt>96||c.nt%2||![c.nr,c.pipeNr].every(n=>Number.isInteger(n)&&n>=1&&n<=16))e.push('Even angular mesh 8–96 per half; radial 1–16');return e;
}
function meshContact(c){
 const nodes=[],elements=[],regions=[],fixed=new Set(),pairs=[],bolts=[],seams=[];
 function region(ri,ro,nt,nr,start,span,closed,E,nu,name,angles=null){const offset=nodes.length,nj=closed?nt:nt+1,id=(i,j)=>offset+i*nj+(closed?(j+nt)%nt:j);for(let i=0;i<=nr;i++)for(let j=0;j<nj;j++){const a=angles?angles[j]:start+span*j/nt,r=ri+(ro-ri)*i/nr;nodes.push([r*Math.cos(a),r*Math.sin(a)]);}const first=elements.length;for(let i=0;i<nr;i++)for(let j=0;j<nt;j++)elements.push({ids:[id(i,j),id(i+1,j),id(i+1,j+1),id(i,j+1)],D:material({E,nu,mode:c.mode}),nu});regions.push({name,first,count:elements.length-first,nodeFirst:offset,nodeCount:nodes.length-offset});return id;}
 const n=c.nt,a0=Math.asin(c.splitGap/(2*c.ri)),span=Math.PI-2*a0,angles=Array.from({length:2*(n+1)},(_,j)=>a0+(j>n?Math.PI:0)+span*(j%(n+1))/n),np=angles.length;
 const U=region(c.ri,c.ro,n,c.nr,a0,span,false,c.E,c.nu,'Upper clamp'),L=region(c.ri,c.ro,n,c.nr,Math.PI+a0,span,false,c.E,c.nu,'Lower clamp'),P=region(c.pipeRi,c.pipeRo,np,c.pipeNr,0,2*Math.PI,true,c.pipeE,c.pipeNu,'Pipe',angles);
 // Explicit guide conditions: x=0 on inner and outer apex for each half,
 // bottom apex y=0 (shoe restraint); pipe held at three scalar ports.
 for(const id of [U,L]){fixed.add(2*id(c.nr,n/2));fixed.add(2*id(0,n/2));}fixed.add(2*L(0,n/2)+1);fixed.add(2*P(0,0)+1);fixed.add(2*P(0,n)+1);fixed.add(2*P(0,n/2));
 for(const [s,id] of [[0,U],[1,L]])for(let j=0;j<=n;j++){const a=a0+s*Math.PI+span*j/n,x=Math.cos(a),y=Math.sin(a),i=id(0,j),p=P(c.pipeNr,s*(n+1)+j),area=c.width*c.pipeRo*span/n*(j===0||j===n?.5:1);pairs.push({angle:a,side:s,area,g0:c.ri-c.pipeRo,k:c.kn*area,v:[[2*i,x],[2*i+1,y],[2*p,-x],[2*p+1,-y]]});}
 for(const [name,uj,lj] of [['Right',0,n],['Left',n,0]]){const v=[];for(let i=0;i<=c.nr;i++){const w=(i===0||i===c.nr?.5:1)/c.nr;v.push([2*U(i,uj)+1,w],[2*L(i,lj)+1,-w]);}bolts.push({name,k:c['k'+name],g0:c['close'+name],v});
 // Projected vertical cut-face stop; not an ear or true sliding surface.
 for(let i=0;i<=c.nr;i++){const area=c.width*(c.ro-c.ri)/c.nr*(i===0||i===c.nr?.5:1),a=U(i,uj),b=L(i,lj);seams.push({name,area,k:c.kn*area,g0:nodes[a][1]-nodes[b][1],v:[[2*a+1,1],[2*b+1,-1]]});}}
 return {nodes,elements,regions,fixed,pairs,bolts,seams,P,np,integration:c.integration??'nodal'};
}
const cgGauss=[[-1,-1],[1,-1],[1,1],[-1,1]].map(v=>v.map(x=>x/Math.sqrt(3)));
function addK(rows,i,j,v){rows[i].set(j,(rows[i].get(j)||0)+v);}
function dotv(v,u){return v.reduce((s,[i,w])=>s+w*u[i],0);}
function matvec(rows,u){return Float64Array.from(rows,r=>{let s=0;for(const [j,v] of r)s+=v*u[j];return s;});}
function norm(v){return Math.sqrt(v.reduce((s,x)=>s+x*x,0));}
function buildContact(c,m){const {nodes,elements,P}=m,n=nodes.length*2,K=Array.from({length:n},()=>new Map()),f=new Float64Array(n);for(const {ids,D} of elements){const xy=ids.map(i=>nodes[i]),d=ids.flatMap(i=>[2*i,2*i+1]);for(const [x,y] of cgGauss){const {B,det}=shape(x,y,xy);for(let a=0;a<8;a++)for(let b=0;b<8;b++)addK(K,d[a],d[b],c.width*det*(B[0][a]*(D[0]*B[0][b]+D[1]*B[1][b])+B[1][a]*(D[1]*B[0][b]+D[2]*B[1][b])+D[3]*B[2][a]*B[2][b]));}}
 for(let j=0;j<m.np;j++){const a=P(0,j),b=P(0,j+1),dx=nodes[b][0]-nodes[a][0],dy=nodes[b][1]-nodes[a][1];for(const i of [a,b]){f[2*i]+=c.width*c.pipePi*dy/2;f[2*i+1]-=c.width*c.pipePi*dx/2;}}return {K,f};}
// Compile active tangent once per Newton iteration.
function contactCG(rows,f,fixed){
 const n=f.length,off=new Int32Array(n+1),diag=new Float64Array(n);for(let i=0;i<n;i++)off[i+1]=off[i]+(fixed.has(i)?0:rows[i].size);const col=new Int32Array(off[n]),val=new Float64Array(off[n]);for(let i=0;i<n;i++){if(fixed.has(i))continue;diag[i]=rows[i].get(i);if(!(diag[i]>0))fail('Invalid tangent diagonal','CL_A1_REFUSED');let k=off[i];for(const [j,v] of rows[i]){col[k]=j;val[k++]=v;}}
 const x=new Float64Array(n),r=Float64Array.from(f),p=new Float64Array(n),ap=new Float64Array(n);let rz=0,n0=0;for(let i=0;i<n;i++){if(fixed.has(i)){r[i]=0;continue;}p[i]=r[i]/diag[i];rz+=r[i]*p[i];n0+=r[i]*r[i];}if(!n0)return x;
 for(let iter=0;iter<Math.min(40000,n*8);iter++){let pap=0;for(let i=0;i<n;i++){let v=0;for(let k=off[i];k<off[i+1];k++)v+=val[k]*p[col[k]];ap[i]=v;pap+=v*p[i];}if(!(pap>0))fail('Nonpositive tangent curvature','CL_A1_REFUSED');const a=rz/pap;let rr=0,zr=0;for(let i=0;i<n;i++){x[i]+=a*p[i];r[i]-=a*ap[i];rr+=r[i]*r[i];if(diag[i])zr+=r[i]*r[i]/diag[i];}if(rr/n0<1e-20)return x;const b=zr/rz;for(let i=0;i<n;i++)p[i]=diag[i]?r[i]/diag[i]+b*p[i]:0;rz=zr;}
 fail('Contact linear residual not converged','CL_A1_REFUSED');
}
// Exact integration of the piecewise-linear signed gap over the compressed
// subinterval of each reference arc. Two Gauss points integrate its quadratic
// penalty energy and consistent tangent exactly; no contact-node activation jump.
// Reference normals are interpolated through the nodal gap operator, not updated.
function contactQuadrature(m,u){
 if(m.integration!=='segment')return m.pairs;
 const out=[];for(let j=0;j<m.pairs.length-1;j++){
  const a=m.pairs[j],b=m.pairs[j+1];if(a.side!==b.side)continue;
  const ga=a.g0+dotv(a.v,u),gb=b.g0+dotv(b.v,u),cut=ga*gb<0?ga/(ga-gb):null;
  const bounds=cut!=null?[0,cut,1]:[0,1],area=Math.max(a.area,b.area),k=Math.max(a.k,b.k);
  for(let i=0;i<bounds.length-1;i++){const l=bounds[i],r=bounds[i+1];if(r<=l)continue;
   for(const x of [-1/Math.sqrt(3),1/Math.sqrt(3)]){const t=(l+r+(r-l)*x)/2,w=(r-l)/2;
    out.push({angle:(1-t)*a.angle+t*b.angle,side:a.side,g0:(1-t)*a.g0+t*b.g0,area:area*w,k:k*w,v:[...a.v.map(([i,z])=>[i,z*(1-t)]),...b.v.map(([i,z])=>[i,z*t])]});
   }
  }
 }return out;
}
function evaluateContact(K,f,m,u,tangent){const ku=matvec(K,u),r=ku.map((x,i)=>x-f[i]),rows=tangent?K.map(row=>new Map(row)):null;let energy=u.reduce((s,x,i)=>s+x*(ku[i]/2-f[i]),0),springEnergy=0;const contacts=[],bolts=[],seams=[];
 const quad=contactQuadrature(m,u);
 for(const [list,sign,out] of [[quad,-1,contacts],[m.seams,-1,seams],[m.bolts,1,bolts]])for(const p of list){const gap=p.g0+dotv(p.v,u),d=Math.max(0,sign*gap),force=p.k*d;springEnergy+=force*d/2;out.push({gap,force});if(d>0){for(const [i,a] of p.v){r[i]+=sign*force*a;if(rows)for(const [j,b] of p.v)addK(rows,i,j,p.k*a*b);}}}
 energy+=springEnergy;const free=r.map((x,i)=>m.fixed.has(i)?0:x);return {r,free,rows,energy,springEnergy,contacts,bolts,seams,ku,quad};}
export function solveContact(c){const errors=validateContact(c);if(errors.length)fail(errors.join('; '),'CL_A1_REFUSED');const m=meshContact(c),{K,f}=buildContact(c,m);let u=new Float64Array(f.length),iterations=0,converged=false;const ref=Math.max(1,norm(f),Math.abs(c.closeLeft*c.kLeft),Math.abs(c.closeRight*c.kRight),Math.abs(c.ri-c.pipeRo)*c.kn*c.width*c.pipeRo);let ev;
 for(;iterations<80;iterations++){ev=evaluateContact(K,f,m,u,true);if(norm(ev.free)/ref<1e-8){converged=true;break;}let du;try{du=contactCG(ev.rows,ev.free.map(x=>-x),m.fixed);}catch(err){fail('Contact tangent singular or ill-conditioned; guided free-motion state unresolved: '+err.message,'CL_A1_REFUSED');}const slope=ev.free.reduce((s,x,i)=>s+x*du[i],0);let alpha=1,accepted=false;for(let ls=0;ls<30;ls++){const trial=u.map((x,i)=>x+alpha*du[i]),t=evaluateContact(K,f,m,trial,false);if(t.energy<=ev.energy+1e-4*alpha*slope+1e-12*Math.max(1,Math.abs(ev.energy))){u=trial;accepted=true;break;}alpha/=2;}if(!accepted)break;}
 ev=evaluateContact(K,f,m,u,false);if(norm(ev.free)/ref<1e-8)converged=true;
 const cellStress=[],samples=[];for(const {ids,D,nu} of m.elements){const xy=ids.map(i=>m.nodes[i]),ue=ids.flatMap(i=>[u[2*i],u[2*i+1]]);let avg=0;for(const [x,y] of cgGauss){const [sx,sy,t]=stress(shape(x,y,xy).B,ue,D),sz=c.mode==='strain'?nu*(sx+sy):0,vm=Math.sqrt(((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)/2+3*t*t);avg+=vm/4;samples.push(vm);}cellStress.push(avg);}
 const ports=[...m.fixed].map(i=>({node:i>>1,axis:i%2?'y':'x',force:ev.r[i]})),balance=[0,0,0];for(let i=0;i<f.length;i++){const a=f[i]+(m.fixed.has(i)?ev.r[i]:0),xy=m.nodes[i>>1];balance[i%2]+=a;balance[2]+=a*(i%2?xy[0]:-xy[1]);}
 // Reconstruct external force and moment independently for each continuum region.
 const applied=Float64Array.from(f);for(const [list,results,sign] of [[ev.quad,ev.contacts,1],[m.seams,ev.seams,1],[m.bolts,ev.bolts,-1]])for(let j=0;j<list.length;j++)for(const [i,w] of list[j].v)applied[i]+=sign*results[j].force*w;
 for(const i of m.fixed)applied[i]+=ev.r[i];const regionBalance=m.regions.map(reg=>{const values=[0,0,0];for(let i=2*reg.nodeFirst;i<2*(reg.nodeFirst+reg.nodeCount);i++){const xy=m.nodes[i>>1],a=applied[i];values[i%2]+=a;values[2]+=a*(i%2?xy[0]:-xy[1]);}return {name:reg.name,values};});
 const freeMotionWarning=!ev.bolts.some(p=>p.force>0)&&!ev.seams.some(p=>p.force>0)&&!ev.contacts.some((p,i)=>ev.quad[i].side===0&&p.force>0)?'Upper half has no active vertical coupling; rigid translation is indeterminate. Zero stress is not proof of unique displacement.':null;
 const contact=ev.contacts.map((p,i)=>({...p,angle:ev.quad[i].angle,side:ev.quad[i].side,area:ev.quad[i].area,pressure:p.force/ev.quad[i].area}));return {schema:'CL-A1.FEA02B1.guided.v1',converged,iterations,residual:norm(ev.free)/ref,energy:ev.energy,springEnergy:ev.springEnergy,ports,balance,regionBalance,freeMotionWarning,contact,bolts:ev.bolts.map((p,i)=>({...p,name:m.bolts[i].name})),seams:ev.seams.map((p,i)=>({...p,name:m.seams[i].name,area:m.seams[i].area})),nodes:m.nodes,elements:m.elements.map(e=>e.ids),regions:m.regions,u:Array.from(u),cellStress,peakVM:Math.max(...samples),...(m.integration==='segment'?{integration:'segment'}:{}),limitation:'Guided 2D model; fixed reference normals, explicit penalty stiffness, cut-face springs and projected vertical closure stops, no ear geometry or friction. Not a field rating.'};}
// Shared FE primitives for the independent signed friction continuation.
export {meshContact,buildContact,contactCG,evaluateContact,dotv,norm,addK};

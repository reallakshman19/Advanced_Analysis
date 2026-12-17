// fea-core adapter for CL-A1 (N, mm, MPa). Ported from 3D_Converters main aec1e39,
// converters/engineering-calculations/supports/cl-a1/joint-geometry.mjs; see SOURCE_MANIFEST.json.
import {fail} from '../../src/errors.js';
// Explicit, independent planar geometry. Coordinates x along load axis, y transverse.
// All models use an entered thickness b (no implicit symmetry multiplier).
export function validateJoint(c){
 const e=[];for(const k of ['length','depth','width','E','nu','Fx','Fy','M','mesh'])if(!Number.isFinite(c[k]))e.push(k+' required');
 if(e.length)return e;if(!['hole','gusset','fillet'].includes(c.model))e.push('Select geometry');
 if(!(c.length>0&&c.depth>0&&c.width>0&&c.E>0&&c.nu>-1&&c.nu<.5))e.push('Positive dimensions/E and −1 < ν < 0.5 required');
 if(!['stress','strain'].includes(c.mode))e.push('Select constitutive model');
 if(!Number.isInteger(c.mesh)||c.mesh<2||c.mesh>16)e.push('Mesh subdivisions must be integer 2–16');
 if(c.model==='hole'){
  if(c.angularBlend!=null&&(!Number.isFinite(c.angularBlend)||c.angularBlend<0||c.angularBlend>1))e.push('Optional angular spacing blend must be between 0 and 1');
  if(c.bearingIntegration!=null&&!['polygon','circular','elastic-pin'].includes(c.bearingIntegration))e.push('Select polygon, circular or elastic-pin bearing mode');
  if(c.radialMesh!=null&&(!Number.isInteger(c.radialMesh)||c.radialMesh<2||c.radialMesh>32))e.push('Optional radial subdivisions must be integer 2–32');
  if(c.bearingIntegration==='elastic-pin'){for(const k of ['clearance',...(c.pinControl==='force'?['pinForceX','pinForceY','pinForceTol']:['pinTravel']),'pinCoreFraction','pinE','pinNu','pinMesh','pinMaxUpdates','pinGapTol','pinWorkTol'])if(!Number.isFinite(c[k]))e.push(k+' required for elastic pin');if(!(c.clearance>=0&&c.clearance<c.holeRadius&&(c.pinControl==='force'?c.pinForceTol>0:c.pinTravel>=0)&&c.pinCoreFraction>0&&c.pinCoreFraction<1&&c.pinE>0&&c.pinNu>-1&&c.pinNu<.5&&Number.isInteger(c.pinMesh)&&c.pinMesh>=2&&c.pinMesh<=32&&Number.isInteger(c.pinMaxUpdates)&&c.pinMaxUpdates>0&&c.pinGapTol>0&&c.pinWorkTol>0))e.push('Invalid explicit elastic pin dimensions, material or solver controls');if(c.pinControl!=null&&!['travel','force'].includes(c.pinControl))e.push('Select pin core control');if(c.bearingPressure!==0)e.push('Set prescribed pressure to zero for solved pin contact (no double loading)');}
  for(const k of ['holeRadius','holeX','holeY','bearingPressure',...(c.bearingIntegration==='elastic-pin'&&c.pinControl==='force'?[]:['bearingAngle'])])if(!Number.isFinite(c[k]))e.push(k+' required');
  if(!(c.holeRadius>0&&c.holeX>c.holeRadius&&c.length-c.holeX>c.holeRadius&&c.depth/2-Math.abs(c.holeY)>c.holeRadius))e.push('Circular hole must be fully within plate');
  if(!(c.bearingPressure>=0))e.push('Nonnegative peak bearing pressure required (explicit zero = unloaded hole)');
 }
 if(c.model==='gusset'&&!(Number.isFinite(c.tipDepth)&&c.tipDepth>0))e.push('Positive tip depth required (finite loaded edge)');
 if(c.model==='fillet'){
  for(const k of ['baseDepth','baseThickness','leg','weldE','weldNu'])if(!Number.isFinite(c[k]))e.push(k+' required');
  if(!(c.leg>0&&c.leg<c.length&&c.baseThickness>0&&c.baseDepth>c.depth+2*c.leg&&c.weldE>0&&c.weldNu>-1&&c.weldNu<.5))e.push('Require positive leg < free length, base deeper than web + 2 legs, valid weld elasticity');
 }
 if(c.bearingIntegration==='elastic-pin'&&c.model!=='hole')e.push('Elastic pin requires a perforated ear');
 if(c.limit!=null&&!(Number.isFinite(c.limit)&&c.limit>0))e.push('Optional elastic VM criterion must be positive');return e;
}
export function meshJoint(c){
 const errors=validateJoint(c);if(errors.length)fail(errors.join('; '),'CL_A1_REFUSED');
 const {length:L,depth:h,mesh:n}=c,nodes=[],elements=[],regions=[],holeEdges=[],tipEdges=[],fixedNodes=[];
 if(c.model==='hole'){
  // Each outer rectangle side is subdivided exactly. The paired inner ring is
  // sampled along the corresponding rays. Corners are shared, not cut off.
  const corners=[[0,-h/2],[L,-h/2],[L,h/2],[0,h/2]],outer=[];
  for(let k=0;k<4;k++)for(let j=0;j<2*n;j++){const a=corners[k],b=corners[(k+1)%4];let t=j/(2*n);if(c.angularBlend>0&&j>0){const x=a[0]-c.holeX,y=a[1]-c.holeY,ex=b[0]-a[0],ey=b[1]-a[1],theta=Math.atan2(y,x),span=Math.atan2(x*ey-y*ex,x*(x+ex)+y*(y+ey)),u=theta+t*span,dx=Math.cos(u),dy=Math.sin(u),te=(y*dx-x*dy)/(ex*dy-ey*dx);t=(1-c.angularBlend)*t+c.angularBlend*te;}outer.push(a.map((v,i)=>v+(b[i]-v)*t));}
  const nt=outer.length,nr=c.radialMesh??n,id=(i,j)=>i*nt+(j+nt)%nt;
  for(let i=0;i<=nr;i++)for(const [x,y] of outer){const dx=x-c.holeX,dy=y-c.holeY,r=Math.hypot(dx,dy),t=i/nr,s=c.holeRadius+(r-c.holeRadius)*t;nodes.push([c.holeX+s*dx/r,c.holeY+s*dy/r]);}
  for(let i=0;i<nr;i++)for(let j=0;j<nt;j++){elements.push([id(i,j),id(i+1,j),id(i+1,j+1),id(i,j+1)]);regions.push('ear');}
  for(let j=0;j<nt;j++){holeEdges.push([id(0,j),id(0,j+1)]);if(j>=2*n&&j<4*n)tipEdges.push([id(nr,j),id(nr,j+1)]);if(j>=6*n)fixedNodes.push(id(nr,j));}
  fixedNodes.push(id(nr,0));
 }else if(c.model==='gusset'){
  const nx=4*n,ny=2*n,id=(i,j)=>i*(ny+1)+j;
  for(let i=0;i<=nx;i++){const t=i/nx,d=h+(c.tipDepth-h)*t;for(let j=0;j<=ny;j++)nodes.push([L*t,d*(j/ny-.5)]);}
  for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){elements.push([id(i,j),id(i+1,j),id(i+1,j+1),id(i,j+1)]);regions.push('gusset');}
  for(let j=0;j<=ny;j++){fixedNodes.push(id(0,j));if(j<ny)tipEdges.push([id(nx,j),id(nx,j+1)]);}
 }else{
  // Bonded base, web and two explicit triangular fillets. Tessellate each
  // macro triangle with equal edge subdivisions then split each into 3 Q4s.
  // Shared coordinate IDs ensure conformity at material interfaces.
  const B=c.baseThickness,H=c.baseDepth,a=c.leg,scale=Math.max(L+B,H),map=new Map();
  const node=p=>{const key=p.map(v=>Math.round(v/scale*1e12)).join(',');if(!map.has(key)){map.set(key,nodes.length);nodes.push(p);}return map.get(key);};
  const mid=(p,q)=>[(p[0]+q[0])/2,(p[1]+q[1])/2];
  function quadTri(p,q,r,region){const o=[(p[0]+q[0]+r[0])/3,(p[1]+q[1]+r[1])/3],pq=mid(p,q),qr=mid(q,r),rp=mid(r,p);for(const v of [[p,pq,o,rp],[q,qr,o,pq],[r,rp,o,qr]]){elements.push(v.map(node));regions.push(region);}}
  function tri(p,q,r,region){if((q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])<0)[q,r]=[r,q];const at=(i,j)=>[p[0]+(q[0]-p[0])*i/n+(r[0]-p[0])*j/n,p[1]+(q[1]-p[1])*i/n+(r[1]-p[1])*j/n];for(let i=0;i<n;i++)for(let j=0;j<n-i;j++){quadTri(at(i,j),at(i+1,j),at(i,j+1),region);if(i+j<n-1)quadTri(at(i+1,j),at(i+1,j+1),at(i,j+1),region);}}
  function rect(x0,x1,y0,y1,region){const p=[x0,y0],q=[x1,y0],r=[x1,y1],s=[x0,y1];tri(p,q,r,region);tri(p,r,s,region);}
  const ys=[-H/2,-h/2-a,-h/2,h/2,h/2+a,H/2];for(let i=0;i<ys.length-1;i++)rect(0,B,ys[i],ys[i+1],'base');
  rect(B,B+a,-h/2,h/2,'web');rect(B+a,B+L,-h/2,h/2,'web');
  tri([B,h/2],[B+a,h/2],[B,h/2+a],'weld');tri([B,-h/2],[B,-h/2-a],[B+a,-h/2],'weld');
  const eps=scale*1e-10,tip=[];nodes.forEach(([x,y],i)=>{if(Math.abs(x)<eps)fixedNodes.push(i);if(Math.abs(x-B-L)<eps)tip.push(i);});tip.sort((i,j)=>nodes[i][1]-nodes[j][1]);for(let j=1;j<tip.length;j++)tipEdges.push([tip[j-1],tip[j]]);
 }
 return {nodes,elements,regions,fixedNodes,tipEdges,holeEdges,tipX:c.model==='fillet'?c.baseThickness+L:L,tipDepth:c.model==='gusset'?c.tipDepth:h};
}

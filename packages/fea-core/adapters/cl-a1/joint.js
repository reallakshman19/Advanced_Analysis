// fea-core adapter for CL-A1 (N, mm, MPa). Ported from 3D_Converters main aec1e39,
// converters/engineering-calculations/supports/cl-a1/joint-continuum.mjs; see SOURCE_MANIFEST.json.
import {fail} from '../../src/errors.js';
import {pinForceEquilibrium} from './pin-force-control.js';
import {ringFactor,pinElasticRows,contactPrincipal,solvePinContact} from './pin-contact.js';
import {circularBearingEdge} from './bearing-load.js';
import {material,shape,stress} from '../../src/elements/q4-plane.js';
import {jacobiPcg as solveCG} from '../../src/linear-solve/jacobi-pcg.js';
import {meshJoint,validateJoint} from './joint-geometry.js';
// Plane elasticity on explicit conforming Q4 domains, using existing FE primitives.
export function solveJoint(c){
 const mesh=meshJoint(c),{nodes,elements,regions,tipEdges,holeEdges,tipX,tipDepth}=mesh;
 const b=c.width,D=material(c),Dw=c.model==='fillet'?material({...c,E:c.weldE,nu:c.weldNu}):D;
 const nd=nodes.length*2,rows=Array.from({length:nd},()=>new Map()),f=new Float64Array(nd),fixed=new Set(mesh.fixedNodes.flatMap(i=>[2*i,2*i+1]));
 const g=1/Math.sqrt(3),gauss=[[-g,-g],[g,-g],[g,g],[-g,g]],areas={},peaks={};
 for(const [j,ids] of elements.entries()){
  const xy=ids.map(i=>nodes[i]),dofs=ids.flatMap(i=>[2*i,2*i+1]),mat=regions[j]==='weld'?Dw:D;let area=0;
  for(const [x,y] of gauss){const {B,det}=shape(x,y,xy);area+=det;for(let i=0;i<8;i++)for(let k=0;k<8;k++){
   const a=b*det*(B[0][i]*(mat[0]*B[0][k]+mat[1]*B[1][k])+B[1][i]*(mat[1]*B[0][k]+mat[2]*B[1][k])+mat[3]*B[2][i]*B[2][k]);const row=rows[dofs[i]],col=dofs[k];row.set(col,(row.get(col)||0)+a);
  }}areas[regions[j]]=(areas[regions[j]]??0)+area;
 }
 const A=b*tipDepth,I=b*tipDepth**3/12;
 function edgeLoad(ids,traction){const [i,j]=ids,[x0,y0]=nodes[i],[x1,y1]=nodes[j],ds=Math.hypot(x1-x0,y1-y0)/2;for(const xi of [-g,g]){const N=[(1-xi)/2,(1+xi)/2],x=N[0]*x0+N[1]*x1,y=N[0]*y0+N[1]*y1,[tx,ty]=traction(x,y,x1-x0,y1-y0);for(const [k,a] of [[i,N[0]],[j,N[1]]]){f[2*k]+=b*ds*a*tx;f[2*k+1]+=b*ds*a*ty;}}}
 for(const ids of tipEdges)edgeLoad(ids,(x,y)=>[c.Fx/A-c.M*y/I,1.5*c.Fy/A*(1-(2*y/tipDepth)**2)]);
 const wrench=v=>nodes.reduce((s,[x,y],i)=>[s[0]+v[2*i],s[1]+v[2*i+1],s[2]+x*v[2*i+1]-y*v[2*i]], [0,0,0]);
 const endWrench=wrench(f);
 // Prescribed half-cosine bearing pressure on polygonal hole edges. Not contact.
 if(c.model==='hole'&&c.bearingIntegration!=='elastic-pin'){const a=c.bearingAngle*Math.PI/180,dx=Math.cos(a),dy=Math.sin(a);for(const ids of holeEdges)if(c.bearingIntegration==='circular'){const [i,j]=ids,load=circularBearingEdge(c,nodes[i],nodes[j]);f[2*i]+=load[0];f[2*i+1]+=load[1];f[2*j]+=load[2];f[2*j+1]+=load[3];}else edgeLoad(ids,(x,y,ex,ey)=>{const length=Math.hypot(ex,ey),nx=ey/length,ny=-ex/length; // clockwise normal of CCW hole edge points into plate
  const pressure=c.bearingPressure*Math.max(0,nx*dx+ny*dy);return [pressure*nx,pressure*ny];});}
 const pin=c.bearingIntegration==='elastic-pin'?solvePinContact(c,mesh,rows,f,fixed):null;if(pin)f.set(pin.f);const applied=wrench(f),bearingWrench=applied.map((v,i)=>v-endWrench[i]),sol=pin?{x:pin.u,residual:pin.residual,iterations:pin.iterations}:solveCG(rows,f,fixed),u=sol.x;let energy=0,work=0,maxDisp=0;
 const reaction=new Float64Array(nd);for(let i=0;i<nd;i++){let ku=0;for(const [j,a] of rows[i])ku+=a*u[j];if(fixed.has(i))reaction[i]=ku-f[i];energy+=u[i]*ku/2;work+=u[i]*f[i];}
 const reactions=wrench(reaction),balance=reactions.map((v,i)=>v+applied[i]),samples=[],cellStress=[];
 for(const [j,ids] of elements.entries()){const xy=ids.map(i=>nodes[i]),ue=ids.flatMap(i=>[u[2*i],u[2*i+1]]),reg=regions[j],mat=reg==='weld'?Dw:D,nu=reg==='weld'?c.weldNu:c.nu;let avg=0;for(const [xi,eta] of gauss){const {B}=shape(xi,eta,xy),[sx,sy,txy]=stress(B,ue,mat),sz=c.mode==='strain'?nu*(sx+sy):0,vm=Math.sqrt(((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)/2+3*txy*txy),N=[(1-xi)*(1-eta),(1+xi)*(1-eta),(1+xi)*(1+eta),(1-xi)*(1+eta)].map(v=>v/4),x=N.reduce((s,v,i)=>s+v*xy[i][0],0),y=N.reduce((s,v,i)=>s+v*xy[i][1],0);samples.push({x,y,sx,sy,sz,txy,vm,region:reg});avg+=vm/4;peaks[reg]=Math.max(peaks[reg]??0,vm);}cellStress.push(avg);}
 for(let i=0;i<nodes.length;i++)maxDisp=Math.max(maxDisp,Math.hypot(u[2*i],u[2*i+1]));
 let tipMean=[0,0],tipLength=0;for(const [i,j] of tipEdges){const l=Math.hypot(nodes[j][0]-nodes[i][0],nodes[j][1]-nodes[i][1]);tipLength+=l;for(let k=0;k<2;k++)tipMean[k]+=l*(u[2*i+k]+u[2*j+k])/2;}tipMean=tipMean.map(v=>v/tipLength);
 const peakVM=Math.max(...Object.values(peaks));
 return {schema:'CL-A1.FEA03.joint.v1',...mesh,u:Array.from(u),cellStress,samples,areas,peaks,peakVM,elasticRatio:c.limit!=null?peakVM/c.limit:null,maxDisp,tipMean,applied,bearingWrench,endWrench,reactions,balance,energy,work,residual:sol.residual,iterations:sol.iterations,...(pin?{pinContact:pin.contact}:{}),reference:{tipX,tipArea:A,tipInertia:I,netLigamentArea:c.model==='hole'?b*(c.depth-2*c.holeRadius):null,filletThroat:c.model==='fillet'?c.leg/Math.sqrt(2):null},limitation:pin?pin.contact.limitation+' '+(pin.contact.converged?'Equilibrium resolved.':'Unresolved contact; trial state only.'):'Explicit parametric planar elastic geometry. Prescribed forces/pressure; bonded fillets; no bolt contact, crack, plasticity, buckling, residual stress or actual CL-S1/S2 assembly rating.'};
}

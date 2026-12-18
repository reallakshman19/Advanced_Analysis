import { fail } from '../../src/errors.js';

/**
 * PU-A1 cast-ring platen check (N, mm, MPa), as the FEA Benchmark Workbench
 * (3D_Converters PR465) runs it for the six CAST-A / CAST-B cases.
 *
 * Copied from 3D_Converters main aec1e39,
 * converters/engineering-calculations/supports/pu-a1-external/annulus-elasticity.js
 * (a classic script there). Arithmetic unchanged; the function is exported as
 * solvePlatenAnnulus, and refusals are FeaCoreErrors with the same words.
 * This quarter-symmetry Q4 annulus keeps its own element loop and PCG: it is
 * a separate, frozen research model, and changing its numerics would break
 * the workbench's stored readings.
 */
/* Independent 2D small-strain annular elasticity research, Q4 isoparametric elements.
 * Quarter symmetry; explicit material law, mesh and contact patch; no production defaults.
 * N, mm, MPa. Not a three-dimensional contact/strength model. */
export function solvePlatenAnnulus(o){
 const {ri,ro,B,E,nu,nr,nt,mode,P,patch_deg,pressure}=o;
 if(!(ri>0&&ro>ri&&B>0&&E>0&&nu>-1&&nu<.5&&Number.isInteger(nr)&&nr>=2&&Number.isInteger(nt)&&nt>=4&&['plane-stress','plane-strain'].includes(mode)&&Number.isFinite(P)&&P>=0&&Number.isFinite(pressure)&&pressure>=0&&Number.isFinite(patch_deg)&&patch_deg>=0&&patch_deg<=90))fail('Explicit admissible inputs required','PU_A1_PLATEN_INPUT_INVALID',{inputs:o});
 const n=(nr+1)*(nt+1),id=(j,k)=>j*(nt+1)+k,xy=[],dof=new Int32Array(2*n).fill(-1);let nd=0;
 for(let j=0;j<=nr;j++)for(let k=0;k<=nt;k++){const r=ri+(ro-ri)*j/nr,a=Math.PI*k/(2*nt);xy.push([r*Math.cos(a),r*Math.sin(a)]);const m=id(j,k);if(k!==nt)dof[2*m]=nd++;if(k!==0)dof[2*m+1]=nd++;}
 const K=Array.from({length:nd},()=>new Map()),F=new Float64Array(nd),force=new Float64Array(2*n);
 const fac=mode==='plane-stress'?E/(1-nu*nu):E/((1+nu)*(1-2*nu));
 const D=mode==='plane-stress'?[[fac,fac*nu,0],[fac*nu,fac,0],[0,0,fac*(1-nu)/2]]:[[fac*(1-nu),fac*nu,0],[fac*nu,fac*(1-nu),0],[0,0,fac*(1-2*nu)/2]];
 const ga=[-1/Math.sqrt(3),1/Math.sqrt(3)],sg=[[-1,-1],[1,-1],[1,1],[-1,1]];
 const elements=[];
 for(let j=0;j<nr;j++)for(let k=0;k<nt;k++){
  const ix=[id(j,k),id(j+1,k),id(j+1,k+1),id(j,k+1)],ke=new Float64Array(64);
  for(const a of ga)for(const b of ga){
   const da=sg.map(([u,v])=>u*(1+v*b)/4),db=sg.map(([u,v])=>v*(1+u*a)/4);
   let xa=0,xb=0,ya=0,yb=0;ix.forEach((m,l)=>{xa+=xy[m][0]*da[l];xb+=xy[m][0]*db[l];ya+=xy[m][1]*da[l];yb+=xy[m][1]*db[l];});
   const det=xa*yb-xb*ya;if(det<=0)fail('Nonpositive Jacobian','PU_A1_PLATEN_JACOBIAN_NONPOSITIVE');
   const Q=[new Float64Array(8),new Float64Array(8),new Float64Array(8)];
   for(let l=0;l<4;l++){const dx=(yb*da[l]-ya*db[l])/det,dy=(-xb*da[l]+xa*db[l])/det;Q[0][2*l]=dx;Q[1][2*l+1]=dy;Q[2][2*l]=dy;Q[2][2*l+1]=dx;}
   for(let x=0;x<8;x++)for(let y=0;y<8;y++){let v=0;for(let l=0;l<3;l++)for(let m=0;m<3;m++)v+=Q[l][x]*D[l][m]*Q[m][y];ke[8*x+y]+=v*det*B;}
  }
  const g=ix.flatMap(m=>[2*m,2*m+1]);elements.push([g,ke]);
  for(let x=0;x<8;x++){const a=dof[g[x]];if(a<0)continue;for(let y=0;y<8;y++){const b=dof[g[y]];if(b<0)continue;K[a].set(b,(K[a].get(b)||0)+ke[8*x+y]);}}
 }
 const add=(j,k,x,y)=>{const m=id(j,k);force[2*m]+=x;force[2*m+1]+=y;};
 // Integrate radial traction with linear boundary shape functions on the circular parameter.
 function traction(j,angleEnd,scale){
  const step=Math.PI/(2*nt),r=j===0?ri:ro;
  for(let k=0;k<nt;k++){const a=k*step,b=Math.min((k+1)*step,angleEnd);if(b<=a)break;
   for(const g of ga){const q=(a+b)/2+g*(b-a)/2,w=(b-a)/2*r*B*scale,N=(q-a)/step;const fx=w*Math.cos(q),fy=w*Math.sin(q);add(j,k,fx*(1-N),fy*(1-N));add(j,k+1,fx*N,fy*N);}
  }
 }
 if(P>0){if(patch_deg===0)add(nr,0,-P/2,0);else{const angle=patch_deg*Math.PI/180;traction(nr,angle,-P/(2*ro*B*Math.sin(angle)));}}
 if(pressure>0)traction(0,Math.PI/2,pressure);
 for(let j=0;j<2*n;j++)if(dof[j]>=0)F[dof[j]]=force[j];
 const rows=K.map(m=>[Int32Array.from(m.keys()),Float64Array.from(m.values())]),diag=Float64Array.from(K.map((m,j)=>m.get(j)));
 const dot=(a,b)=>{let s=0;for(let j=0;j<a.length;j++)s+=a[j]*b[j];return s;},mul=(x,y)=>{for(let j=0;j<nd;j++){const [c,v]=rows[j];let s=0;for(let k=0;k<c.length;k++)s+=v[k]*x[c[k]];y[j]=s;}};
 const x=new Float64Array(nd),rr=F.slice(),z=Float64Array.from(rr,(v,j)=>v/diag[j]),d=z.slice(),q=new Float64Array(nd),norm=Math.sqrt(dot(F,F));let rz=dot(rr,z),res=norm,iter=0;
 for(;iter<Math.max(1000,nd*6)&&res>Math.max(1e-10,norm*1e-10);iter++){mul(d,q);const alpha=rz/dot(d,q);if(!Number.isFinite(alpha))fail('Nonfinite PCG','PU_A1_PLATEN_PCG_NONFINITE');for(let j=0;j<nd;j++){x[j]+=alpha*d[j];rr[j]-=alpha*q[j];z[j]=rr[j]/diag[j];}res=Math.sqrt(dot(rr,rr));const rz2=dot(rr,z),beta=rz2/rz;for(let j=0;j<nd;j++)d[j]=z[j]+beta*d[j];rz=rz2;}
 if(res>Math.max(1e-9,norm*1e-8))fail('PCG did not converge','PU_A1_PLATEN_PCG_NOT_CONVERGED',{residual:res});
 const U=Float64Array.from(dof,j=>j>=0?x[j]:0),reaction=new Float64Array(2*n);
 for(const [g,ke] of elements)for(let j=0;j<8;j++)for(let k=0;k<8;k++)reaction[g[j]]+=ke[8*j+k]*U[g[k]];
 let rx=0,ry=0,fx=0,fy=0,energy=0;for(let j=0;j<2*n;j++){energy+=U[j]*reaction[j]/2;if(j%2===0){fx+=force[j];if(dof[j]<0)rx+=reaction[j]-force[j];}else{fy+=force[j];if(dof[j]<0)ry+=reaction[j]-force[j];}}
 const surface=j=>{const ux=U[2*id(j,0)],uy=U[2*id(j,nt)+1];return {loadedDiameterChange_mm:2*ux,transverseDiameterChange_mm:2*uy,spread_mm:2*(uy-ux),radialAtLoad_mm:ux,radialAtTransverse_mm:uy};};
 return {outer:surface(nr),inner:surface(0),nodes:n,elements:nr*nt,dofs:nd,iterations:iter,residualRelative:norm?res/norm:0,forceBalance_N:[fx+rx,fy+ry],quarterForce_N:[fx,fy],energy_Nmm:energy,work_Nmm:dot(F,x),inputs:{...o}};
}

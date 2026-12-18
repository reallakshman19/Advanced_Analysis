import { fail } from '../errors.js';

/**
 * Jacobi-preconditioned conjugate gradients on Map rows.
 *
 * Copied from CL-A1's solveCG() (3D_Converters main aec1e39,
 * converters/engineering-calculations/supports/cl-a1/continuum-fea.mjs).
 * Arithmetic, tolerances and iteration cap unchanged: stop at a relative
 * residual below 1e-10, refuse above 1e-8, at most min(40000, 8n) iterations.
 * Refusals are FeaCoreErrors with the same words.
 *
 * rows: array of Map(column -> value), symmetric; f: right-hand side;
 * fixed: Set of DOFs held at zero (their rows are skipped and their residual
 * entries zeroed). Returns { x, iterations, residual }.
 */
export function jacobiPcg(rows,f,fixed){
 const n=f.length,x=new Float64Array(n),r=Float64Array.from(f),p=new Float64Array(n),z=new Float64Array(n),ap=new Float64Array(n),diag=new Float64Array(n);
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);for(let i=0;i<n;i++){diag[i]=rows[i].get(i);if(fixed.has(i))r[i]=0;else if(!(diag[i]>0))fail('Invalid stiffness diagonal','PCG_DIAGONAL_INVALID',{dof:i});z[i]=fixed.has(i)?0:r[i]/diag[i];p[i]=z[i];}
 const norm=Math.sqrt(dot(r,r));if(!norm)return {x,iterations:0,residual:0};let rz=dot(r,z),residual=1,iterations=0;
 for(;iterations<Math.min(40000,n*8);iterations++){
  for(let i=0;i<n;i++){let s=0;if(!fixed.has(i))for(const [j,v] of rows[i])s+=v*p[j];ap[i]=s;}
  const pap=dot(p,ap);if(!(pap>0))fail('Nonpositive CG curvature','PCG_CURVATURE_NONPOSITIVE',{iteration:iterations});const alpha=rz/pap;
  for(let i=0;i<n;i++){x[i]+=alpha*p[i];r[i]-=alpha*ap[i];}residual=Math.sqrt(dot(r,r))/norm;if(residual<1e-10){iterations++;break;}
  for(let i=0;i<n;i++)z[i]=fixed.has(i)?0:r[i]/diag[i];const next=dot(r,z),beta=next/rz;for(let i=0;i<n;i++)p[i]=z[i]+beta*p[i];rz=next;
 }
 if(residual>=1e-8)fail('Linear solution did not converge; relative residual '+residual,'PCG_NOT_CONVERGED',{residual,iterations});
 return {x,iterations,residual};
}

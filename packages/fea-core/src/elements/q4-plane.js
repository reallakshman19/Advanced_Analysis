import { fail } from '../errors.js';

/**
 * Four-node isoparametric plane element (Q4), plane stress or plane strain.
 *
 * Copied from CL-A1's continuum kernel (3D_Converters main aec1e39,
 * converters/engineering-calculations/supports/cl-a1/continuum-fea.mjs),
 * which every CL-A1 continuum solver and the FEA Benchmark Workbench (PR465)
 * use. The arithmetic of material(), shape() and stress() is unchanged, so
 * results match CL-A1 bit for bit; the only change is that a bad element is
 * refused with a FeaCoreError instead of a plain Error.
 *
 * Units are whatever the caller uses consistently (CL-A1 passes N, mm, MPa).
 * Node order is counterclockwise; the DOF order of B is [u1 v1 u2 v2 u3 v3 u4 v4].
 */
export const Q4_PLANE = Object.freeze({
  id: 'fea-core-q4-plane',
  version: '1.0.0',
  integration: '2x2 Gauss',
  modes: Object.freeze(['stress', 'strain']),
});

/** The 2x2 Gauss points CL-A1 integrates with, in its order. */
const G = 1 / Math.sqrt(3);
export const Q4_GAUSS = Object.freeze([[-G, -G], [G, -G], [G, G], [-G, G]].map((p) => Object.freeze(p)));

/**
 * Elastic constants as [D11, D12, D22, D33] for plane stress (`mode: 'stress'`)
 * or plane strain (`mode: 'strain'`).
 */
export function material(c) {
  if (!(Number.isFinite(c?.E) && c.E > 0 && Number.isFinite(c?.nu) && c.nu > -1 && c.nu < 0.5)) fail('Q4 material needs E > 0 and -1 < nu < 0.5.', 'Q4_MATERIAL_INVALID', { E: c?.E, nu: c?.nu });
  if (!Q4_PLANE.modes.includes(c.mode)) fail("Q4 material mode must be 'stress' or 'strain'.", 'Q4_MATERIAL_INVALID', { mode: c.mode });
  const {E,nu:v}=c;const k=c.mode==='stress'?E/(1-v*v):E/((1+v)*(1-2*v));return c.mode==='stress'?[k,k*v,k,k*(1-v)/2]:[k*(1-v),k*v,k*(1-v),k*(1-2*v)/2];
}

/** Strain-displacement matrix B (3 x 8) and Jacobian determinant at (x, y) in the parent square. */
export function shape(x,y,xy){
 const dx=[-(1-y),1-y,1+y,-(1+y)].map(v=>v/4),dy=[-(1-x),-(1+x),1+x,1-x].map(v=>v/4);
 let a=0,b=0,c=0,d=0;for(let i=0;i<4;i++){a+=dx[i]*xy[i][0];b+=dy[i]*xy[i][0];c+=dx[i]*xy[i][1];d+=dy[i]*xy[i][1];}
 const det=a*d-b*c;if(!(det>0))fail('Nonpositive Jacobian','Q4_JACOBIAN_NONPOSITIVE',{xy,point:[x,y],det});
 const B=[new Float64Array(8),new Float64Array(8),new Float64Array(8)];for(let i=0;i<4;i++){const X=(d*dx[i]-c*dy[i])/det,Y=(-b*dx[i]+a*dy[i])/det;B[0][2*i]=X;B[1][2*i+1]=Y;B[2][2*i]=Y;B[2][2*i+1]=X;}
 return {B,det};
}

/** In-plane stress [sx, sy, txy] from B, element displacements u (length 8) and D. */
export function stress(B,u,D){const e=B.map(b=>b.reduce((s,v,i)=>s+v*u[i],0));return [D[0]*e[0]+D[1]*e[1],D[1]*e[0]+D[2]*e[1],D[3]*e[2]];}

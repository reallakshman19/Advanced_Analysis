/**
 * Test-only oracle. NOT part of fea-core.
 *
 * `beamK` and `linear` are copied from PU-A1 R10,
 * GitHub reallakshman19/3D_Converters,
 * converters/engineering-calculations/supports/pu-a1-r10.html
 * at main fe86cd0e9e64758dd0b927da21e2b62d3fba2840 (git blob
 * cb1f5022824968e6df16e3d0b6c55a45155a34bf): beamK from line 235, linear from
 * lines 1343-1344, and `finite` from line 1324 (the definition in scope for
 * linear). The only edits are `export` and the removal of one leading
 * space of indentation. Units are PU-A1's: N, mm, MPa.
 *
 * fea-core's tests solve the same frames with this oracle and with fea-core,
 * so a difference between the two would show up as a failed check.
 */
const finite=v=>typeof v==='number'&&Number.isFinite(v);
export function beamK(E,A,I,L){let a=E*A/L,b=12*E*I/L**3,c=6*E*I/L**2,d=4*E*I/L,e=2*E*I/L;return [[a,0,0,-a,0,0],[0,b,c,0,-b,c],[0,c,d,0,-c,e],[-a,0,0,a,0,0],[0,-b,-c,0,b,-c],[0,c,e,0,-c,d]]}
export function linear(A,b){let n=b.length;A=A.map(r=>new Map(r));b=b.slice();for(let k=0;k<n;k++){let p=k,m=Math.abs(A[k].get(k)||0);if(m<1e-8){for(let i=k+1;i<n;i++){let v=Math.abs(A[i].get(k)||0);if(v>m){m=v;p=i;}}}if(m<1e-10||!finite(m)){if(Math.abs(b[k])<1e-7){A[k].set(k,1);b[k]=0;continue;}return null;}if(p!==k){[A[p],A[k]]=[A[k],A[p]];[b[p],b[k]]=[b[k],b[p]];}let row=A[k],v=row.get(k);for(let i=k+1;i<n;i++){let z=A[i].get(k);if(!z)continue;let f=z/v;A[i].delete(k);for(let [j,w] of row){if(j<=k)continue;let h=(A[i].get(j)||0)-f*w;if(Math.abs(h)>1e-12)A[i].set(j,h);else A[i].delete(j);}b[i]-=f*b[k];}}
  let x=Array(n).fill(0);for(let i=n-1;i>=0;i--){let v=b[i];for(let [j,w] of A[i])if(j>i)v-=w*x[j];x[i]=v/A[i].get(i);if(!finite(x[i]))return null;}return x;}

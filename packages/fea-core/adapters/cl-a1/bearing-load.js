// fea-core adapter for CL-A1 (N, mm, MPa). Ported from 3D_Converters main aec1e39,
// converters/engineering-calculations/supports/cl-a1/bearing-load.mjs; see SOURCE_MANIFEST.json.
import {fail} from '../../src/errors.js';
// Consistent nodal loads from the specified circular pressure distribution.
// Intersect each radial line of action with its straight Q4 chord so that
// the distributed force and its moment about the hole centre are preserved.
export function circularBearingEdge(c,p,q){
 const R=c.holeRadius,ax=p[0]-c.holeX,ay=p[1]-c.holeY,bx=q[0]-c.holeX,by=q[1]-c.holeY;
 const a=Math.atan2(ay,ax),span=Math.atan2(ax*by-ay*bx,ax*bx+ay*by),end=a+span;
 if(!(span>0&&span<Math.PI))fail('Circular bearing requires counterclockwise hole edges','CL_A1_REFUSED');
 const alpha=c.bearingAngle*Math.PI/180,breaks=[a,end];
 for(const side of [-Math.PI/2,Math.PI/2]){const z=alpha+side+2*Math.PI*Math.ceil((a-alpha-side)/(2*Math.PI));if(z>a&&z<end)breaks.push(z);}
 breaks.sort((x,y)=>x-y);const f=[0,0,0,0];
 const absc=[-.9602898564975363,-.7966664774136267,-.525532409916329,-.1834346424956498,.1834346424956498,.525532409916329,.7966664774136267,.9602898564975363],weights=[.1012285362903763,.2223810344533745,.3137066458778873,.362683783378362,.362683783378362,.3137066458778873,.2223810344533745,.1012285362903763];
 for(let i=1;i<breaks.length;i++){const m=(breaks[i]+breaks[i-1])/2,h=(breaks[i]-breaks[i-1])/2;for(let j=0;j<absc.length;j++){const theta=m+h*absc[j],x=Math.cos(theta),y=Math.sin(theta),ca=ax*y-ay*x,cb=bx*y-by*x,t=ca/(ca-cb),scale=c.width*R*c.bearingPressure*Math.max(0,Math.cos(theta-alpha))*h*weights[j];f[0]+=(1-t)*scale*x;f[1]+=(1-t)*scale*y;f[2]+=t*scale*x;f[3]+=t*scale*y;}}
 return f;
}

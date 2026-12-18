const sum=(xs,fn)=>xs.reduce((a,x)=>a+fn(x),0);
export function splitResult(r){
  const top=r.halves[0],face=side=>top.interfaces.find(f=>f.side===side).applied;
  const [,,moment]=top.reaction;
  return {
    values:{left:face('Left'),right:face('Right'),fy:top.reaction[1],moment},
    ...(r.pipe?{independentPipe:{inner:r.pipe.innerDisplacement,outer:r.pipe.outerDisplacement,peak:r.pipe.peakVM,initialGap:r.initialGap,warnings:r.warnings}}:{}),
    diagnostics:{halves:r.halves.map(h=>({applied:h.applied,reaction:h.reaction,residual:h.residual})),scope:r.scope},
    mesh:r.halves.map((h,i)=>({nodes:h.nodes,elements:h.elements,region:i})),
  };
}
export function normalResult(r){
  const left=r.bolts.find(b=>/^left/i.test(b.name))?.force;
  const right=r.bolts.find(b=>/^right/i.test(b.name))?.force;
  if(!Number.isFinite(left)||!Number.isFinite(right))throw Error('Installed spring identities were not found in the result.');
  const warning=r.freeMotionWarning||(!r.converged?'Contact solve did not converge. Results are diagnostic only.':null);
  return {
    values:{normal:sum(r.contact,p=>p.force),left,right,leftRight:left-right,
      openForce:Math.max(0,...r.contact.filter(x=>x.gap>=0).map(x=>x.force)),
      penetration:Math.max(0,...r.contact.map(x=>-x.gap))},
    diagnostics:{converged:r.converged,residual:r.residual,balance:r.balance,regionBalance:r.regionBalance,
      ports:r.ports,integration:r.integration??'nodal',warning,scope:r.limitation},
    mesh:warning?null:r.regions.map((reg,i)=>({nodes:r.nodes,elements:r.elements.slice(reg.first,reg.first+reg.count),region:i})),
    profile:r.contact.map(({angle,side,gap,pressure})=>({angle,side,gap,pressure})),
    warning,
  };
}

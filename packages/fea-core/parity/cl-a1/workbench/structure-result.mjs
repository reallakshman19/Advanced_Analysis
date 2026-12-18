export function structureResult(r,kind,input){
  const [rx,ry,mz]=r.reactions;
  const [ux,uy]=r.tipMean;
  const [bearingX,bearingY]=r.bearingWrench??[null,null];
  const pin=r.pinContact;
  const pinContact=pin?Object.fromEntries(['converged','active','force','gapMin','complementarity','pinResidual','updates','shift']
    .map(k=>[k,pin[k]])):null;
  const warning=r.pinContact&&!r.pinContact.converged?'Local pin contact is unresolved. No accepted stress field.':null;
  return {values:{rx,ry,mz,ux,uy,bearingX,bearingY,peak:r.peakVM},warning,
    diagnostics:{scope:r.limitation,kind,balance:r.balance,energy:r.energy,work:r.work,residual:r.residual,
      applied:r.applied??[input.Fx,input.Fy,input.M+input.length*input.Fy],bearingWrench:r.bearingWrench??null,...(pinContact?{pinContact}:{})},
    shape:warning?null:{nodes:r.nodes,elements:r.elements,stress:r.cellStress,u:r.u},
  };
}

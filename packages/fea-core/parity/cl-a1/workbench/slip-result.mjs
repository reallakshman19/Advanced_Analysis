const max=(xs,fn)=>Math.max(0,...xs.map(fn));
const mag=v=>Array.isArray(v)?Math.hypot(...v):Math.abs(v);
export function slipResult(result,caseKind){
  const points=result.base?.contact??[];
  const accepted=result.steps.filter(s=>s.accepted);
  const traction=accepted.flatMap(s=>s.traction);
  const open=traction.filter(p=>p.gap>=0||p.normal===0);
  const history=result.steps.map(s=>({rotation:s.rotation,axial:s.axial??null,accepted:s.accepted,warning:s.warning??null,
    torque:s.torque??null,axialForce:s.axialForce??null,normal:s.normal??null,sliding:s.sliding??null,
    dissipation:s.dissipation??null,cumulativeDissipation:s.cumulativeDissipation??null,
    interfaceMomentDefect:s.interfaceMomentDefect??null,traction:s.traction??[],
  }));
  const warning=result.warning||(!result.converged?(result.steps.find(s=>!s.accepted)?.warning??'Service history not fully resolved.'):null);
  const values={installed:points.reduce((v,p)=>v+p.force,0),accepted:accepted.length,
    peakTorque:accepted.length?max(accepted,s=>Math.abs(s.torque)):null,
    peakAxial:accepted.length&&caseKind==='cl-combined'?max(accepted,s=>Math.abs(s.axialForce)):null,
    openTraction:open.length?max(open,p=>mag(p.force)):null,
    capExcess:traction.length?max(traction,p=>mag(p.force)-p.cap):null,
    dissipation:accepted.length?accepted.at(-1).cumulativeDissipation:null};
  return {values,warning,history,diagnostics:{
    openSamples:open.length, converged:result.converged,installationConverged:result.base?.converged??false,
    installationWarning:result.base?.freeMotionWarning??null,installationResidual:result.base?.residual??null,
    installationSprings:result.base?.bolts?.map(({name,force})=>({name,force}))??[],
    scope:result.limitation??null,
  }};
}

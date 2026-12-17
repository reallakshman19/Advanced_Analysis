export function pressureResult(r,input){
  const groups=Array.from({length:input.nr},()=>({radius:0,hoop:0,radial:0,count:0}));
  for(let i=0;i<r.samples.length;i++){
    const j=Math.floor(i/(4*input.nt));
    const s=r.samples[i],g=groups[j];
    if(!g)throw Error('Unexpected annulus integration-point order.');
    g.radius+=s.r;g.hoop+=s.st;g.radial+=s.sr;g.count++;
  }
  const radialProfile=groups.filter(x=>x.count).map(x=>({radius:x.radius/x.count,hoop:x.hoop/x.count,radial:x.radial/x.count}));
  return {values:{inner:r.innerDisplacement,outer:r.outerDisplacement,peak:r.peakVM},diagnostics:{elements:r.elements.length,residual:r.residual,reactions:r.reactions},radialProfile,
    shape:{nodes:r.nodes,elements:r.elements,stress:r.cellStress,u:r.u}};
}

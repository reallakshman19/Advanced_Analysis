/*
 * TEST-ONLY COPY. PU-A1 R10 design screens, used by the fea-core full-model
 * parity tests as the app-side `screens` hook of adapters/pu-a1/run.js.
 *
 * Source: 3D_Converters PR460 (head 0342be2a94905eeb3d8618ed1f2fc549a4b34fe7),
 * converters/engineering-calculations/supports/pu-a1-r10.html
 * (blob 3c9e8fd837f77e7955cc5f2bc47f6e92e0943ce6), script rg-worker-source:
 * sectionNet(), transverseSeat(), hardwareAudit(), carrierAudit() and
 * sectionChecks(), copied verbatim (worker lines 118-119, 122-141 and
 * 289-425). Only the export line at the end is added.
 *
 * Units are PU-A1's (N, mm, N*mm, MPa). These screens are PU-A1 design
 * checks; fea-core does not own them. In R10 they take part in first-event
 * step refinement, so the parity tests pass them in to get R10's path.
 * Not used by fea-core itself (src/ and adapters/ never import this file).
 */
 function sectionNet(sec,dh,xc){let [name,m,I,Z,Av,b,t,typ,J,tf,e,r1]=sec;if(typ==='Angle'){let rs=[[xc-dh/2,t,(xc-dh/2)/2,t/2],[b-xc-dh/2,t,(xc+dh/2+b)/2,t/2],[t,b-t,t/2,(b+t)/2]],sum=f=>rs.reduce((s,r)=>s+f(...r),0),A=sum((w,h)=>w*h),cx=sum((w,h,x)=>w*h*x)/A,cy=sum((w,h,x,y)=>w*h*y)/A,ix=sum((w,h,x,y)=>w*h**3/12+w*h*(y-cy)**2),iy=sum((w,h,x,y)=>h*w**3/12+w*h*(x-cx)**2),ixy=sum((w,h,x,y)=>w*h*(x-cx)*(y-cy)),In=ix-ixy**2/iy,dist=0;for(let [w,h,x,y] of rs)for(let a of [-1,1])for(let b of [-1,1])dist=Math.max(dist,Math.abs(y+b*h/2-cy-ixy/iy*(x+a*w/2-cx)));return [A,In,In/dist]}
 let h=+name.split(' ')[1],A=m*1e6/7850,ah=dh*tf,an=A-ah,dy=-(tf/2-h/2)*ah/an,In=I-dh*tf**3/12-ah*(tf/2-h/2)**2-an*dy**2;return [an,In,In/(h/2+Math.abs(dy))]}

/* IR2-D: condensed transverse seat contact. Uses actual axial reaction from
   accepted planar state; not a 3D plate or equilibrium feedback model. */
/* COMMON-FEA:transverseSeat:BEGIN */
function transverseSeat(P,theta,Kf,Kr,k,ri,ro){
 const finite=Number.isFinite,pi=Math.PI;
 if(![P,theta,Kf,Kr,k,ri,ro].every(finite)||P<0||Kf<=0||Kr<0||k<=0||ri<0||ro<=ri)return null;
 const A=pi*(ro*ro-ri*ri),I=pi*(ro**4-ri**4)/4,sign=Math.sign(theta),ang=Math.abs(theta);
 // Positive half-plane x>=a: exact zeroth, first and second disk moments.
 const disk=(r,a)=>{if(r===0||a>=r)return [0,0,0];if(a<=-r)return [pi*r*r,0,pi*r**4/4];const y=Math.sqrt(Math.max(0,r*r-a*a)),q=Math.acos(a/r);return [r*r*q-a*y,2*y**3/3,(r**4*q+a*y*(r*r-2*a*a))/4];};
 const ann=a=>{const o=disk(ro,a),i=disk(ri,a);return o.map((x,j)=>x-i[j]);};
 function contact(beta){const slope=k*beta,mean=P/A;if(P===0)return {force_N:0,moment_Nmm:0,minPressure_MPa:0,maxPressure_MPa:0,contactArea_mm2:0,fullContact:false};
  if(mean>=slope*ro)return {force_N:P,moment_Nmm:slope*I,minPressure_MPa:mean-slope*ro,maxPressure_MPa:mean+slope*ro,contactArea_mm2:A,fullContact:true};
  let lo=-ro,hi=ro;for(let j=0;j<56;j++){const a=(lo+hi)/2,[A0,A1]=ann(a);if(slope*(A1-a*A0)>P)lo=a;else hi=a;}
  const a=(lo+hi)/2,[A0,A1,A2]=ann(a);return {force_N:slope*(A1-a*A0),moment_Nmm:slope*(A2-a*A1),minPressure_MPa:0,maxPressure_MPa:slope*(ro-a),contactArea_mm2:A0,fullContact:false};
 }
 let beta=0,M=0,q=contact(0),flange=theta,rod=theta;
 if(P>0&&Kr>0){let lo=0,hi=ang;for(let j=0;j<56;j++){const b=(lo+hi)/2,v=contact(b);if(b+v.moment_Nmm*(1/Kf+1/Kr)>ang)hi=b;else lo=b;}beta=(lo+hi)/2;q=contact(beta);M=sign*q.moment_Nmm;flange=theta-M/Kf;rod=M/Kr;}
 if(P===0){rod=Kr>0?0:theta;beta=Kr>0?ang:0;}
 return {...q,moment_Nmm:M,flangeSlope_rad:flange,rodSlope_rad:rod,relativeTilt_rad:sign*beta,angleResidual_rad:flange-rod-sign*beta,forceResidual_N:q.force_N-P,contactFraction:q.contactArea_mm2/A,flangeK_Nmm_rad:Kf,enteredK_Nmm_rad:Kr,seatK_N_mm3:k};
}
/* COMMON-FEA:transverseSeat:END */
function hardwareAudit(c,m,s,flange,memberRest){
 const g=c.geometry,mat=c.materials,sec=g.sectionData,ok=v=>Number.isFinite(v)&&v>0,pi=Math.PI;
 const tail=g.bolt_D-g.bolt_B/2-m.R,tf=sec[9],washer=g.washers_per_leg>0,foot=washer?g.washer_od_mm:g.nut_face_mm,dh=g.rod_d+g.hole_extra,bore=washer?Math.max(dh,g.washer_id_mm):dh,stack=(g.plate_t_mm||0)+tf+(washer?g.washer_h_mm*g.washers_per_leg:0),nutH=g.nut_h_mm;
 const memberEdges=memberRest.length?[memberRest[0][0],memberRest.at(-1)[0]]:null;
 const checks=[];
 const demand=(name,d,cap,unit,detail)=>({name,demand:d,capacity:ok(cap)?cap:null,unit,utilization:Number.isFinite(d)&&ok(cap)?d/cap:null,detail});
 for(let j=0;j<2;j++){
  const f=flange[j],P=f.axial_N,H=Math.abs(s.guideForce[j]),x=(j?1:-1)*m.guide;
  // Primary-nut intersection only: drawing C is full thread length from tip; locknut never adds strength.
  const first=tail+s.draw[j]-stack,available=[nutH,first,g.bolt_C].every(Number.isFinite)&&nutH>0?Math.max(0,Math.min(nutH,first,g.bolt_C-Math.max(0,first-nutH))):null,eng=Number.isFinite(g.engagement)&&g.engagement>=0&&Number.isFinite(available)?Math.min(g.engagement,available):null;
  const stackMargin=first-nutH-(g.nuts_per_leg-1)*g.locknut_h_mm-g.protrusion_pitches*g.pitch;
  const Ae=pi*eng*g.nut_minor*(.5+(g.bolt_pitch_min-g.nut_minor)/(Math.sqrt(3)*g.pitch)),Ai=pi*eng*g.bolt_major_min*(.5+(g.bolt_major_min-g.nut_pitch_max)/(Math.sqrt(3)*g.pitch));
  const threadOK=[eng,g.pitch,g.nut_minor,g.bolt_major_min,g.bolt_pitch_min,g.nut_pitch_max].every(ok)&&g.bolt_pitch_min>=g.nut_minor&&g.bolt_major_min>=g.nut_pitch_max;
  const efficiency=v=>ok(v)&&v<=1,capExt=threadOK&&efficiency(mat.eff_ext)&&ok(mat.tau_ext)?Ae*mat.eff_ext*mat.tau_ext:null,capInt=threadOK&&efficiency(mat.eff_int)&&ok(mat.tau_int)?Ai*mat.eff_int*mat.tau_int:null;
  // Guide force in the plane acts along M1; use actual longitudinal clear ligament to end in either direction.
  const along=memberEdges?Math.min(x-memberEdges[0],memberEdges[1]-x,2*m.guide-dh):null,lig=along===null?null:along-dh/2;
  const full=f.fullFootprint&&memberEdges!==null&&Math.min(x-memberEdges[0],memberEdges[1]-x,2*m.guide-dh/2)>=foot/2;
  const tau=ok(mat.memberSm)?mat.memberSm/Math.sqrt(3):null,area=pi*(foot*foot-bore*bore)/4;
  const rows=[demand("External thread stripping",P,capExt,"N","Primary nut effective engagement only"),demand("Internal thread stripping",P,capInt,"N","Independent nut shear limit"),demand("Mean bearing pressure",full?P/area:null,mat.memberSm,"MPa","Full supported annulus only"),demand("Hole bearing",f.geometryOK?H/(g.rod_d*tf):null,mat.memberSm,"MPa","Projected area; not code bearing resistance"),demand("Longitudinal tear-out screen",H,ok(lig)&&ok(tau)?2*lig*tf*tau:null,"N","Conservative two-plane ligament screen, not block shear"),demand("Punching shear",P,full&&ok(tau)?pi*foot*tf*tau:null,"N","Full perimeter only; truncated paths not credited")];
  // Uniform annular pressure on the unsupported washer overhang; radial strip screen at nut face, not plate solution.
  const ro=foot/2,ri=bore/2,rn=g.nut_face_mm/2,tw=g.washer_h_mm;
  const p=full?P/area:null,wb=washer&&Number.isFinite(p)&&ok(tw)&&rn>=ri&&rn<=ro?6*p*(ro**3/3-rn*ro**2/2+rn**3/6)/(rn*tw**2):null;
  if(washer)rows.push(demand("Washer radial-strip bending",wb,mat.washerSm,"MPa","Uniform pressure, radial cantilever strip; washer stress limit must be entered"));
  // Optional condensed rotational compatibility sensitivity. K is explicit user input, not inferred from a pin.
  const K=mat.transverseK,theta=f.slope_rad,I=f.width_mm*tf**3/12,Kf=mat.memberE*I/f.lever_mm;
  let compatibility={status:"Not evaluated — enter transverse rod/seat rotational stiffness",moment_Nmm:null};
  if(Number.isFinite(K)&&K>=0&&Number.isFinite(theta)&&ok(Kf)&&full){
   const M=theta*Kf*K/(Kf+K),phi=theta-M/Kf,Ip=pi*(ro**4-ri**4)/4,dp=M*ro/Ip,min=p-dp,max=p+dp,valid=min>=-1e-10;
   compatibility={status:valid?"Conditional full-contact rotational compatibility":"Partial contact — full-contact trial not valid",moment_Nmm:M,flangeSlope_rad:phi,minPressure_MPa:min,maxPressure_MPa:max,fullContact:valid,flangeK_Nmm_rad:Kf,enteredK_Nmm_rad:K,flangeRootMoment_Nmm:P*f.lever_mm-M,flangeRootStress_MPa:6*Math.abs(P*f.lever_mm-M)/(f.width_mm*tf*tf),scope:"One-way condensed sensitivity from coupled axial load; no feedback to planar contact or local washer plate. No capacity credit."};
  }
  // Explicit compression-only seat model supersedes the old full-contact sensitivity only when entered.
  if(mat.transverseSeatK!=null){
   const joint=full?transverseSeat(P,theta,Kf,K,mat.transverseSeatK,ri,ro):null;
   compatibility=joint?{...joint,status:joint.contactFraction===0?'Open seat — no bearing moment':joint.fullContact?'Reduced annular seat — full contact':'Reduced annular seat — partial contact',flangeRootMoment_Nmm:P*f.lever_mm-joint.moment_Nmm,flangeRootStress_MPa:6*Math.abs(P*f.lever_mm-joint.moment_Nmm)/(f.width_mm*tf*tf),scope:'Conditional transverse strip and compression-only annular seat; entered rod rotational stiffness; no planar equilibrium feedback or capacity credit.'}:{status:'Reduced seat unassessed — require full supported footprint, positive seat stiffness and explicit nonnegative rod rotational stiffness',moment_Nmm:null};
  }
  checks.push({leg:f.leg,axial_N:P,guide_N:H,seatOpen:f.seatOpen,engagement_mm:eng,availableEngagement_mm:available,requestedEngagement_mm:g.engagement,stackMargin_mm:stackMargin,externalArea_mm2:threadOK?Ae:null,internalArea_mm2:threadOK?Ai:null,longitudinalLigament_mm:lig,fullFootprint:full,locknut:{count:g.nuts_per_leg-1,creditedCapacity_N:0,retention:"Not established — installation locking procedure and preload retention unverified"},rows,compatibility});
 }
 return checks;
}
function carrierAudit(c,contacts){
 const g=c.geometry,m=c.materials,pi=Math.PI,finite=Number.isFinite,pos=x=>finite(x)&&x>0,nonneg=x=>finite(x)&&x>=0;
 const R=g.carrier_od/2,t=g.carrierWall,ri=R-t,rm=R-t/2,limit=m.carrierSm, E=m.carrierE,nu=m.carrierNu;
 const force=[0,0];let torque=0,normalSum=0;
 const loads=contacts.map(q=>{const a=Math.atan2(q.y,q.x),r=Math.hypot(q.x,q.y),qr=-q.normal,qt=-q.tangent;force[0]+=qr*Math.cos(a)-qt*Math.sin(a);force[1]+=qr*Math.sin(a)+qt*Math.cos(a);torque+=r*qt;normalSum+=q.normal;return {a,qr,qt};});
 const out={force_N:force,torque_Nmm:torque,normalSum_N:normalSum,local:null,global:null,pressure:null,warnings:[],scope:["Reactions on carrier are opposite the solved assembly contacts; installation fixtures are not carrier loads.","Rigid-carrier equilibrium unchanged. Ring is a one-way elastic, axially uniform effective-width strip, not 3D shell/contact capacity.","Global beam includes this one pickup plane; other piping loads must be explicitly supplied at the section. Baseline moments and torsion use internal actions on the positive axial cut face; carrier axis +z."]};
 if(!pos(t)||!pos(ri)){out.warnings.push("Enter positive effective carrier wall thickness below outside radius; pipe integrity not assessed.");return out;}
 const A=pi*(R*R-ri*ri),I=pi*(R**4-ri**4)/4,J=2*I;out.properties={outsideRadius_mm:R,insideRadius_mm:ri,area_mm2:A,I_mm4:I,J_mm4:J};
 const pressureOK=nonneg(g.carrierPi)&&nonneg(g.carrierPo)&&["Closed ends","Open ends"].includes(g.carrierPressureEnds);
 if(pressureOK){const p=g.carrierPi,o=g.carrierPo,C=(p*ri*ri-o*R*R)/(R*R-ri*ri),D=(p-o)*ri*ri*R*R/(R*R-ri*ri),ax=g.carrierPressureEnds==="Closed ends"?C:0;
  out.pressure={internal_MPa:p,external_MPa:o,ends:g.carrierPressureEnds,axial_MPa:ax,surfaces:[ri,R].map(r=>({radius_mm:r,hoop_MPa:C+D/(r*r),radial_MPa:C-D/(r*r)}))};
  if(o>p)out.warnings.push("Net external pressure: shell buckling/collapse is not assessed.");
 }else out.warnings.push("Pressure/end condition incomplete; pressure combination unassessed (enter explicit zeros if unpressurized).");
 if(!finite(g.carrierTemperature)||!pos(limit))out.warnings.push("Enter design temperature and temperature-appropriate carrier study stress; no material properties inferred.");
 if(pos(g.carrierWidth)&&pos(E)&&Number.isInteger(g.carrierHarmonics)&&g.carrierHarmonics>=4&&g.carrierHarmonics<=128){
  const B=g.carrierWidth,nmax=g.carrierHarmonics,ar=B*t,ir=B*t**3/12,z=ir/(t/2),n0=loads.reduce((s,q)=>s+q.qr,0)/(2*pi),modes=[];
  // Fourier coefficients of forces per radian. n=0 radial membrane; n=1 and mean tangential rigid force/torque modes excluded.
  // Ring equilibrium: M'''+M'=-rm*(Qr'+Qt); V=M'/rm; N=M''/rm+Qr.
  for(let n=2;n<=nmax;n++){let rc=0,rs=0,tc=0,ts=0;for(const q of loads){const a=n*q.a;rc+=q.qr*Math.cos(a)/pi;rs+=q.qr*Math.sin(a)/pi;tc+=q.qt*Math.cos(a)/pi;ts+=q.qt*Math.sin(a)/pi;}
   const dp=pressureOK?g.carrierPi-g.carrierPo:null, geometric=dp!==null&&dp>0?dp*B*rm**3/(E*ir*(n*n-1)):0;
   const mc0=rm*(rc-ts/n)/(n*n-1),ms0=rm*(rs+tc/n)/(n*n-1),mc=mc0/(1+geometric),ms=ms0/(1+geometric);
   // Inextensional ring: bending stiffness EI(n²−1)²/R³ plus differential-pressure geometric stiffness Δp B(n²−1).
   // Keep the existing unpressurized membrane/bending screen separately; pressure-stiffened displacement is the independently benchmarked quantity.
   modes.push({n,mc:mc0,ms:ms0,nc:rc-n*n*mc0/rm,ns:rs-n*n*ms0/rm,wc:mc*rm*rm/(E*ir*(n*n-1)),ws:ms*rm*rm/(E*ir*(n*n-1)),pressureStiffnessRatio:geometric,incrementalBendingCos_Nmm:mc,incrementalBendingSin_Nmm:ms});
  }
  let wmin=Infinity,wmax=-Infinity,bmax=0,peak=0,combined=null,thetaPeak=0,deltaDiameter=0;
  const sample=Math.max(360,8*nmax),w=[];
/* COMMON-FEA:ringSampleGrid:BEGIN */
function ringSampleGrid(owner,nmax,sample){
 // One bounded cache per isolated worker, exact sampling angles and order.
 const last=owner.sampleGrid;if(last&&last.nmax===nmax&&last.sample===sample)return last;
 const stride=nmax-1,cos=new Float64Array(sample*stride),sin=new Float64Array(sample*stride);
 for(let i=0;i<sample;i++){const a=2*Math.PI*i/sample;for(let n=2;n<=nmax;n++){const k=i*stride+n-2;cos[k]=Math.cos(n*a);sin[k]=Math.sin(n*a);}}
 return owner.sampleGrid={nmax,sample,stride,cos,sin};
}
/* COMMON-FEA:ringSampleGrid:END */
  const grid=ringSampleGrid(carrierAudit,nmax,sample);
  for(let i=0;i<sample;i++){const a=2*pi*i/sample;let M=0,N=n0,W=0;for(const v of modes){const k=i*grid.stride+v.n-2,co=grid.cos[k],si=grid.sin[k];M+=v.mc*co+v.ms*si;N+=v.nc*co+v.ns*si;W+=v.wc*co+v.ws*si;}
   w.push(W);wmin=Math.min(wmin,W);wmax=Math.max(wmax,W);bmax=Math.max(bmax,Math.abs(M));const stress=Math.max(Math.abs(N/ar+M/z),Math.abs(N/ar-M/z));if(stress>peak){peak=stress;thetaPeak=a;}
   if(out.pressure){const si=out.pressure.surfaces[0].hoop_MPa+N/ar-M/z,so=out.pressure.surfaces[1].hoop_MPa+N/ar+M/z;combined=Math.max(combined??0,Math.abs(si),Math.abs(so));}
  }
  let dmin=Infinity,dmax=-Infinity;for(let i=0;i<sample/2;i++){const d=w[i]+w[i+sample/2];dmin=Math.min(dmin,d);dmax=Math.max(dmax,d);}deltaDiameter=dmax-dmin;
  out.local={pressureStiffnessModel:pressureOK&&g.carrierPi>g.carrierPo?"Positive differential pressure geometric stiffness (ring displacement only)":"Unpressurized reference displacement",stressModel:"Existing unpressurized ring contact stress screen + pressure membrane stress; not a pressure-stiffened stress solution",width_mm:B,harmonics:nmax,membraneForce_N:n0,peakRingMoment_Nmm:bmax,peakContactHoop_MPa:peak,peakPressurePlusRingHoop_MPa:combined,peakAngle_deg:thetaPeak*180/pi,radialMin_mm:wmin,radialMax_mm:wmax,diameterSpread_mm:deltaDiameter,ovalization_pct:100*deltaDiameter/(2*R),n2:modes[0],screenUtilization:combined!==null&&pos(limit)&&finite(g.carrierTemperature)?combined/limit:null};
  if(pressureOK&&g.carrierPi>g.carrierPo)out.warnings.push("Pressure geometric stiffness included in idealized ring displacement only; contact stress screen unchanged, no coupled shell/contact feedback.");
  if(t/rm>.1)out.warnings.push("Ring thin-wall approximation questionable (t/rm > 0.1).");
  if(Math.max(Math.abs(wmin),Math.abs(wmax))>t/2)out.warnings.push("Ring displacement exceeds half wall thickness; small-deformation result conditional.");
  if(out.local.screenUtilization>1)out.warnings.push("Carrier ring hoop stress screen exceeded.");
 }else out.warnings.push("Local ring requires explicit effective axial width, Young modulus and 4–128 integer harmonics; width is not inferred from bolt diameter.");
 const a=g.carrierSpanLeft,b=g.carrierSpanRight,L=a+b;
 const beamOK=pos(a)&&pos(b)&&g.carrierBendingBC==="Simply supported"&&["Left restrained","Right restrained","Both restrained","Unrestrained"].includes(g.carrierTorsionBC);
 if(beamOK){
  const rx=force.map(v=>-v*b/L),ry=force.map(v=>-v*a/L),mx=force[1]*a*b/L,my=-force[0]*a*b/L,F=Math.hypot(...force);
  let tL=null,tR=null,rotation=null;const bc=g.carrierTorsionBC,G=pos(E)&&finite(nu)&&nu>-1&&nu<.5?E/(2*(1+nu)):null;
  if(bc==="Left restrained"){tL=-torque;tR=0;}else if(bc==="Right restrained"){tL=0;tR=-torque;}else if(bc==="Both restrained"){tL=-torque*b/L;tR=-torque*a/L;}else if(Math.abs(torque)<1e-8){tL=0;tR=0;}
  if(tL!==null&&G&&bc!=="Unrestrained")rotation=-((bc==="Right restrained"?tR*b:tL*a))/(G*J);
  const shear=Math.max(a,b)/L*F,baseOK=[g.carrierBaseN,g.carrierBaseMx,g.carrierBaseMy,g.carrierBaseT].every(finite);
  let combined=null;
  if(baseOK&&out.pressure&&tL!==null){
   const M=Math.hypot(mx+g.carrierBaseMx,my+g.carrierBaseMy),N=g.carrierBaseN/A+out.pressure.axial_MPa;
   // Cut torsion signs on opposite sides are opposite for reactions on the same carrier.
   const T=Math.max(Math.abs(g.carrierBaseT-tL),Math.abs(g.carrierBaseT+tR));
   let vm=0;for(const p of out.pressure.surfaces){for(const sign of [-1,1]){const axial=N+sign*M*p.radius_mm/I,tau=T*p.radius_mm/J;vm=Math.max(vm,Math.sqrt(.5*((axial-p.hoop_MPa)**2+(p.hoop_MPa-p.radial_MPa)**2+(p.radial_MPa-axial)**2)+3*tau*tau));}}
   combined={moment_Nmm:M,axialMean_MPa:N,peakTorque_Nmm:T,peakVonMises_MPa:vm,utilization:pos(limit)&&finite(g.carrierTemperature)?vm/limit:null};
  }
  out.global={span_mm:L,leftReaction_N:rx,rightReaction_N:ry,incrementMx_Nmm:mx,incrementMy_Nmm:my,incrementBending_MPa:Math.hypot(mx,my)*R/I,incrementShear_N:shear,transverseShearNeutralAxis_MPa:shear*(2*(R**3-ri**3)/3)/(I*2*t),leftTorqueReaction_Nmm:tL,rightTorqueReaction_Nmm:tR,incrementTorsion_MPa:tL===null?null:Math.max(Math.abs(tL),Math.abs(tR))*R/J,deflectionAtPickup_mm:pos(E)?F*a*a*b*b/(3*E*I*L):null,rotation_rad:rotation,combined};
  if(tL===null)out.warnings.push("Unrestrained carrier torque is nonzero; no static torsional equilibrium or combined global screen.");
  if(!baseOK)out.warnings.push("Baseline piping axial force, biaxial bending and torsion incomplete; incremental pickup effects only.");
  if(combined?.utilization>1)out.warnings.push("Carrier global elastic stress screen exceeded.");
 }else out.warnings.push("Global assessment requires explicit left/right spans, simply supported bending and selected torsional restraints.");
 out.warnings.push("Local hoop screen is not combined local shell von Mises, buckling, indentation, fatigue or code stress intensification. Global VM omits transverse shear at bending extremes; neutral-axis shear is reported separately.");
 return out;
}
function sectionChecks(c,m,s,ends,memberElements,elements,memberRest=[]){
/* COMMON-FEA:signedRodFibres:BEGIN */
function signedRodFibres(N,M,A,I,a,R){
 // Signed moment convention: positive M tensions the inner fibre.
 if(![N,M,A,I,a].every(Number.isFinite)||A<=0||I<=0||a<=0||!(R===null||Number.isFinite(R)&&R>a))return null;
 const axial=N/A;let inner,outer,neutralRadius=null;
 if(R===null){inner=M*a/I;outer=-inner;}
 else {const e=a*a/(2*(R+Math.sqrt(R*R-a*a)));neutralRadius=R-e;
  inner=M*(a-e)/(A*e*(R-a));outer=M*(-a-e)/(A*e*(R+a));}
 return {axial_MPa:axial,innerNormal_MPa:axial+inner,outerNormal_MPa:axial+outer,peakAbsNormal_MPa:Math.max(Math.abs(axial+inner),Math.abs(axial+outer)),neutralRadius_mm:neutralRadius,convention:'Positive signed section moment tensions inner fibre. Normal stress only; existing conservative combined screen retained.'};
}
/* COMMON-FEA:signedRodFibres:END */
 const g=c.geometry,mat=c.materials,sec=g.sectionData,positive=v=>Number.isFinite(v)&&v>0;
 let crown=null,thread=null,shank=null,net=null;const flange=[],holeRows=[],worst=(a,b)=>!a||b.stress_MPa>a.stress_MPa?b:a;
 for(const el of elements){const e=m.els[el.i],d=e.d,A=e.A,a=d/2,curved=m.arc.includes(e.i)&&m.arc.includes(e.j),root=d===m.root,rad=m.r,ec=curved?a*a/(2*(rad+Math.sqrt(rad*rad-a*a))):null;
  for(const [end,M] of [[el.i,el.M1],[el.j,-el.M2]]){const axial=el.N/A,coef=curved?Math.max(Math.abs((rad-ec)/(rad-a)-1),Math.abs((rad-ec)/(rad+a)-1))/(A*ec):a/e.I,bending=Math.abs(M)*coef,shear=4*Math.abs(el.V)/(3*A),stress=Math.hypot(Math.abs(axial)+bending,Math.sqrt(3)*shear),row={element:[el.i,el.j],end,diameter_mm:d,axial_N:el.N,shear_N:el.V,moment_Nmm:M,axial_MPa:axial,bending_MPa:bending,shear_MPa:shear,stress_MPa:stress,utilization:stress/mat.Sm,section:curved?"Crown":root?"Thread root":"Shank",cutMoment_Nmm:-M,signedNormalFibres:signedRodFibres(el.N,-M,A,e.I,a,curved?rad:null)};if(curved)crown=worst(crown,row);else if(root)thread=worst(thread,row);else shank=worst(shank,row);}
 }
 if(!sec)return {crown,thread,shank,net,flange,holeRows,limitations:["M1 section undefined"]};
 const [name,mass,Ig,Zg,Av,b,tw,typ,J,tf,depth,r1]=sec,dh=g.rod_d+g.hole_extra,washer=g.washers_per_leg>0,foot=washer?g.washer_od_mm:g.nut_face_mm,bore=washer?Math.max(dh,g.washer_id_mm):dh,nutEnvelope=2*Math.max(g.nut_af_mm,g.nuts_per_leg===2?g.locknut_af_mm:0)/Math.sqrt(3),lever=Math.max(g.root_allow,r1)+g.edge+Math.max(foot,nutEnvelope)/2,xc=tw+lever,clear=[xc-dh/2-tw,b-xc-dh/2],width=Math.min(foot,b),annulus=Math.PI*(foot*foot-bore*bore)/4,geometryOK=[dh,foot,bore,tf,tw,lever,width].every(positive)&&clear.every(v=>v>=0)&&foot>bore;
 const [an,In,Zn]=geometryOK?sectionNet(sec,dh,xc):[null,null,null],validNet=[an,In,Zn].every(positive),fullFootprint=geometryOK&&xc-foot/2>=tw&&xc+foot/2<=b;
 for(let j=0;j<2;j++){const P=Math.max(0,s.leg[j]),H=Math.abs(s.guideForce[j]),M=P*lever,Istrip=width*tf**3/12,stress=geometryOK?6*M/(width*tf*tf):null;
  flange.push({leg:j?"Right":"Left",axial_N:P,guide_N:H,seatOpen:s.seatOpen[j],lever_mm:lever,width_mm:width,thickness_mm:tf,moment_Nmm:M,stress_MPa:stress,deflection_mm:geometryOK&&positive(mat.memberE)?P*lever**3/(3*mat.memberE*Istrip):null,slope_rad:geometryOK&&positive(mat.memberE)?P*lever**2/(2*mat.memberE*Istrip):null,utilization:stress===null?null:stress/mat.memberSm,meanBearing_MPa:fullFootprint?P/annulus:null,geometryOK,fullFootprint});
  for(const el of memberElements){const node=ends[j];if((el.i!==node&&el.j!==node)||!validNet)continue;const M=el.i===node?el.M1:-el.M2,stress=Math.hypot(Math.abs(el.N)/an+Math.abs(M)/Zn,Math.sqrt(3)*Math.abs(el.V)/Av),row={leg:j?"Right":"Left",element:[el.i,el.j],node,axial_N:el.N,shear_N:el.V,moment_Nmm:M,area_mm2:an,inertia_mm4:In,modulus_mm3:Zn,stress_MPa:stress,utilization:stress/mat.memberSm};holeRows.push(row);net=worst(net,row);}
 }
 return {crown,thread,shank,net,flange,holeRows,hardware:hardwareAudit(c,m,s,flange,memberRest),geometry:{hole_mm:dh,centreFromOuterWeb_mm:xc,remainingLigaments_mm:clear,validNet,fullFootprint},limitations:["Curved-beam fibre envelope; no notch or fatigue.","Elastic net section; gross shear area retained, not rupture or tear-out.","One-way physical-bearing-width strip, not coupled plate/washer contact.","Additional out-of-plane moment unresolved; no automatic eta credit."]};
}

export { sectionChecks, carrierAudit, hardwareAudit, transverseSeat, sectionNet };

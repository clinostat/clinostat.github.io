(()=>{'use strict';
/* Independent, offline research-only local aggregate forecasting.
   No networking, storage, personal records, staffing decisions, or order logic.
   Candidate selection, interval calibration and later evaluation separated by
   target-availability gaps. Not a clinical or operational decision system. */
'use strict';
const SCHEMA=['week_ending','appointments_requested','visits_completed','available_slots','scheduled_staff_hours','worked_staff_hours','consumable_units_used'];
const MIN_WEEKS=96,MAX_WEEKS=260,BLOCK=16,DAY=86400000;
const LABELS={appointments_requested:'Appointment requests',visits_completed:'Completed visits',worked_staff_hours:'Worked staff hours',consumable_units_used:'Consumable units used'};
const CANDIDATES=['persistence','mean4','seasonal','ridge','boosted_stumps','median_ensemble','damped_trend','seasonal_shift','tiny_neural'];
const CONTEXT_CANDIDATES=['context_ridge','context_boosted','context_ensemble'];
const ML=['ridge','boosted_stumps','median_ensemble'];
const BASE=['persistence','mean4','seasonal'];
const MODEL_NAMES={persistence:'Last observation',mean4:'4-week mean',seasonal:'Year-ago week (or persistence)',ridge:'Regularized autoregression',boosted_stumps:'Gradient-boosted trees',median_ensemble:'Median ensemble',damped_trend:'Damped local trend',seasonal_shift:'Seasonal change blend',tiny_neural:'Small neural network',context_ridge:'Context-enhanced regression',context_boosted:'Context-enhanced trees',context_ensemble:'Context ensemble'};
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const med=a=>{let b=[...a].sort((x,y)=>x-y),i=Math.floor(b.length/2);return b.length%2?b[i]:(b[i-1]+b[i])/2};
const clamp=(x,l,h)=>Math.min(h,Math.max(l,x));
const mae=(a,b)=>avg(a.map((v,i)=>Math.abs(v-b[i])));
const rmse=(a,b)=>Math.sqrt(avg(a.map((v,i)=>(v-b[i])**2)));
function iso(d){return new Date(d).toISOString().slice(0,10)}
function todayUTC(){return iso(Date.now())}
function validDate(d){return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&iso(Date.parse(d))===d&&new Date(d+'T00:00:00Z').getUTCDay()===6}
function parseCSV(text,asof=todayUTC()){
 if(typeof text!=='string'||text.length>1_000_000)throw Error('CSV exceeds 1 MB.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(asof)||!Number.isFinite(Date.parse(asof)))throw Error('Invalid review date.');
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 const split=s=>s.split(',').map(x=>x.trim().replace(/^"([^"]*)"$/,'$1'));
 if(split(lines.shift()||'').join(',')!==SCHEMA.join(','))throw Error('The file must use the exact seven aggregate columns. No extra columns or identifiers.');
 if(lines.length<MIN_WEEKS||lines.length>MAX_WEEKS)throw Error('Provide 96 to 260 consecutive historical weekly observations.');
 const rows=lines.map((line,i)=>{
   const fields=split(line);
   if(fields.length!==SCHEMA.length)throw Error('Invalid column count in row '+(i+2)+'.');
   if(!validDate(fields[0])||fields[0]>asof)throw Error('Invalid Saturday or future date in row '+(i+2)+'.');
   const values=fields.slice(1).map((v,j)=>{
     if(!/^\d+(\.\d{1,3})?$/.test(v)||!Number.isFinite(+v)||+v>1e8||(![3,4].includes(j)&&!Number.isInteger(+v)))throw Error('Missing, nonnumeric, negative or invalid aggregate in row '+(i+2)+'.');
     return +v;
   });
   return [fields[0],...values];
 }).sort((a,b)=>a[0].localeCompare(b[0]));
 for(let i=1;i<rows.length;i++)if(Date.parse(rows[i][0])-Date.parse(rows[i-1][0])!==7*DAY)throw Error('Reporting weeks must be unique and consecutive.');
 return rows;
}
function synthetic(asof=todayUTC(),n=112){
 let d=new Date(asof+'T00:00:00Z');d=new Date(d.valueOf()-((d.getUTCDay()+1)%7)*DAY);
 // Purely generated seasonal data, not a real clinic or evidence of performance.
 return Array.from({length:n},(_,i)=>{
   let w=iso(d.valueOf()-(n-1-i)*7*DAY);
   let seasonal=28*Math.sin(i*2*Math.PI/52.18)+8*Math.cos(i*4*Math.PI/52.18);
   let noise=((i*29+17)%19)-9,req=Math.max(30,Math.round(210+.55*i+seasonal+noise));
   let visits=Math.round(req*.87+((i*17)%7)-3),slots=Math.round(240+.5*i+10*Math.sin(i*2*Math.PI/52.18)),sch=Math.round(320+.7*i),worked=Math.round(sch-(i*13)%22);
   return [w,req,visits,slots,sch,worked,Math.round(1.7*visits+15*Math.cos(i*2*Math.PI/52.18))];
 });
}
function features(y,dates,i,h){
 const v=y.map(Math.log1p),last=v[i],recent=v.slice(i-3,i+1),target=Date.parse(dates[i])+h*7*DAY,t=2*Math.PI*(target/(DAY*365.2425));
 const prev=i+h-52,yearAgo=prev>=0?v[prev]-last:0;
 return [last,v[i-1]-last,v[i-2]-last,v[i-4]-last,v[i-8]-last,
   avg(recent)-last,Math.sqrt(avg(recent.map(x=>(x-avg(recent))**2))),
   Math.sin(t),Math.cos(t),yearAgo,prev>=0?1:0];
}
function fitRidge(x,y,alpha=5){
 const n=x.length,d=x[0].length,mu=Array.from({length:d},(_,j)=>avg(x.map(r=>r[j]))),sd=mu.map((m,j)=>Math.max(1e-8,Math.sqrt(avg(x.map(r=>(r[j]-m)**2))))),ym=avg(y);
 const zs=x.map(r=>r.map((v,j)=>(v-mu[j])/sd[j])),aug=Array.from({length:d},(_,j)=>Array.from({length:d+1},(_,k)=>k===d?zs.reduce((s,z,i)=>s+z[j]*(y[i]-ym),0):zs.reduce((s,z)=>s+z[j]*z[k],0)+(j===k?alpha:0)));
 for(let j=0;j<d;j++){
   let pivot=j;for(let k=j+1;k<d;k++)if(Math.abs(aug[k][j])>Math.abs(aug[pivot][j]))pivot=k;
   [aug[j],aug[pivot]]=[aug[pivot],aug[j]];let div=aug[j][j];if(Math.abs(div)<1e-12)throw Error('Singular ridge system.');
   for(let k=j;k<=d;k++)aug[j][k]/=div;
   for(let r=0;r<d;r++)if(r!==j){let f=aug[r][j];for(let k=j;k<=d;k++)aug[r][k]-=f*aug[j][k]}
 }
 const coef=aug.map(r=>r[d]);
 return row=>ym+coef.reduce((s,w,j)=>s+w*(row[j]-mu[j])/sd[j],0);
}
function fitBoost(x,y){
 const base=avg(y),p=y.map(()=>base),trees=[],rate=.12,d=x[0].length;
 // Gradient boosting of shallow regression trees, fixed hyperparameters.
 for(let iter=0;iter<25;iter++){
   const r=y.map((v,i)=>v-p[i]);let best=null;
   for(let j=0;j<d;j++){
     const sorted=x.map((v,i)=>[v[j],i]).sort((a,b)=>a[0]-b[0]);
     const total=r.reduce((s,v)=>s+v,0);let sum=0;
     for(let k=0;k<sorted.length-1;k++){
       sum+=r[sorted[k][1]];
       if(k+1<5||sorted.length-k-1<5||sorted[k][0]===sorted[k+1][0])continue;
       let l=sum/(k+1),rr=(total-sum)/(sorted.length-k-1);
       let gain=(k+1)*l*l+(sorted.length-k-1)*rr*rr;
       if(!best||gain>best.gain)best={j,t:(sorted[k][0]+sorted[k+1][0])/2,l,rr,gain};
     }
   }
   if(!best)break;
   trees.push(best);for(let i=0;i<x.length;i++)p[i]+=rate*(x[i][best.j]<=best.t?best.l:best.rr);
 }
 return row=>base+trees.reduce((s,t)=>s+rate*(row[t.j]<=t.t?t.l:t.rr),0);
}
// Small, fixed, deterministic neural network; no external weights or services.
function fitTinyNeural(x,y){
 const n=x.length,d=x[0].length,k=6,mu=Array.from({length:d},(_,j)=>avg(x.map(r=>r[j]))),sd=mu.map((m,j)=>Math.max(1e-6,Math.sqrt(avg(x.map(r=>(r[j]-m)**2))))),ym=avg(y),ys=Math.max(.02,Math.sqrt(avg(y.map(v=>(v-ym)**2))));
 const z=x.map(r=>r.map((v,j)=>clamp((v-mu[j])/sd[j],-5,5))),t=y.map(v=>clamp((v-ym)/ys,-5,5));
 let w=Array.from({length:k},(_,a)=>Array.from({length:d},(_,j)=>.13*Math.sin((a+1)*17+(j+1)*11))),b=Array(k).fill(0),u=Array.from({length:k},(_,a)=>.10*Math.cos((a+1)*13)),c=0;
 for(let ep=0;ep<36;ep++){
  let gw=Array.from({length:k},()=>Array(d).fill(0)),gb=Array(k).fill(0),gu=Array(k).fill(0),gc=0;
  for(let i=0;i<n;i++){
   const a=w.map((r,j)=>Math.tanh(b[j]+r.reduce((ss,v,l)=>ss+v*z[i][l],0))),e=clamp(c+u.reduce((ss,v,j)=>ss+v*a[j],0)-t[i],-5,5);gc+=e;
   for(let j=0;j<k;j++){gu[j]+=e*a[j];const v=e*u[j]*(1-a[j]*a[j]);gb[j]+=v;for(let l=0;l<d;l++)gw[j][l]+=v*z[i][l]}
  }
  const lr=.055/n;c-=lr*gc;
  for(let j=0;j<k;j++){u[j]-=lr*gu[j]+.001*u[j];b[j]-=lr*gb[j];for(let l=0;l<d;l++)w[j][l]-=lr*gw[j][l]+.001*w[j][l]}
 }
 return row=>{const z=row.map((v,j)=>clamp((v-mu[j])/sd[j],-5,5));return ym+ys*(c+u.reduce((ss,v,j)=>ss+v*Math.tanh(b[j]+w[j].reduce((s,a,l)=>s+a*z[l],0)),0))};
}
// Covariates are lagged one full reporting week. No contemporaneous or future
// observed predictors; calendar seasonality is already known in base features.
function contextFeatures(aux,origin){
 return aux.flatMap(col=>{
  const z=Math.asinh(col[origin-1]),m=avg(col.slice(origin-4,origin).map(Math.asinh));
  return [z,z-m,z-Math.asinh(col[origin-4])];
 });
}
function predictAt(y,dates,origin,h,aux=[]){
 if(![1,2,4].includes(h)||origin<20||origin>=y.length)throw Error('Invalid forecast origin or horizon.');
 // Every training target known at this origin. No future rows passed into fit.
 let x=[],t=[];
 for(let i=8;i+h<=origin;i++){x.push(features(y,dates,i,h));t.push(Math.log1p(y[i+h])-Math.log1p(y[i]))}
 if(x.length<12)throw Error('Not enough past observations for research fit.');
 const last=y[origin],feat=features(y,dates,origin,h),inv=z=>Math.max(0,Math.expm1(clamp(Math.log1p(last)+z,0,Math.log1p(1e8))));
 const pred={persistence:last,mean4:avg(y.slice(origin-3,origin+1)),seasonal:origin+h>=52?y[origin+h-52]:last,ridge:inv(fitRidge(x,t)(feat)),boosted_stumps:inv(fitBoost(x,t)(feat))};
 pred.median_ensemble=med(Object.values(pred));
 const rlog=y.slice(origin-7,origin+1).map(Math.log1p),recent=med(rlog.slice(4))-med(rlog.slice(0,4));
 pred.damped_trend=inv(clamp(recent*h/4,-.7,.7)*.55);
 const prev=origin-52;
 pred.seasonal_shift=prev>=0?inv(.55*clamp(Math.log1p(y[prev+h])-Math.log1p(y[prev]),-1,1)+.15*clamp(recent*h/4,-.7,.7)):pred.damped_trend;
 pred.tiny_neural=inv(fitTinyNeural(x,t)(feat));
 if(aux.length){
  const xc=x.map((row,j)=>row.concat(contextFeatures(aux,j+8))),fc=feat.concat(contextFeatures(aux,origin));
  pred.context_ridge=inv(fitRidge(xc,t,10)(fc));
  pred.context_boosted=inv(fitBoost(xc,t)(fc));
  pred.context_ensemble=med([pred.context_ridge,pred.context_boosted,pred.median_ensemble]);
 }
 if(Object.values(pred).some(v=>!Number.isFinite(v)||v<0))throw Error('Nonfinite forecast rejected.');
 return pred;
}
function temporalSplit(n,h){
 const holdStart=n-h-BLOCK,holdEnd=n-h-1,calEnd=holdStart-h-1,calStart=calEnd-BLOCK+1,devEnd=calStart-h-1,devStart=devEnd-BLOCK+1;
 if(devStart<20||devEnd+h>=calStart||calEnd+h>=holdStart)throw Error('Invalid temporal split.');
 return {development:[devStart,devEnd],calibration:[calStart,calEnd],holdout:[holdStart,holdEnd]};
}
function qConformal(a,level){const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.ceil((s.length+1)*level)-1)]}
function analyzeFacility(rows,metric,h,asof=todayUTC(),mode="historical"){
 const j=SCHEMA.indexOf(metric);if(!Object.prototype.hasOwnProperty.call(LABELS,metric))throw Error('Unsupported aggregate measure.');
 return analyzeSeries(rows.map(r=>r[j]),rows.map(r=>r[0]),metric,h,asof,mode);
}
// Also reusable for clearly identified public aggregate proxy series; never
// relabel them as a facility's real appointment, staff or inventory data.
function analyzeSeries(y,dates,metric,h,asof=todayUTC(),mode="historical",intervalMode="envelope",aux=[]){
 if(y.length<MIN_WEEKS||y.length>MAX_WEEKS||y.length!==dates.length)throw Error('Insufficient history.');
 if(y.some(v=>!Number.isFinite(v)||v<0||v>1e8)||dates.some((d,i)=>!validDate(d)||d>asof||(i>0&&Date.parse(d)-Date.parse(dates[i-1])!==7*DAY)))throw Error('Series contains invalid values or nonconsecutive dates.');
 if(!Array.isArray(aux)||aux.length>3||aux.some(c=>!Array.isArray(c)||c.length!==y.length||c.some(v=>!Number.isFinite(v)||Math.abs(v)>1e8)))throw Error('Invalid or incomplete context series.');
 const pool=aux.length?CANDIDATES.concat(CONTEXT_CANDIDATES):CANDIDATES;
 const split=temporalSplit(y.length,h);
 const preds=(range)=>Array.from({length:range[1]-range[0]+1},(_,k)=>{let i=range[0]+k;return {origin:i,target:i+h,actual:y[i+h],...predictAt(y,dates,i,h,aux)}});
 const dev=preds(split.development),cal=preds(split.calibration),hold=preds(split.holdout),score=(rs,m)=>mae(rs.map(r=>r.actual),rs.map(r=>r[m]));
 const best=arr=>[...arr].sort((a,b)=>score(dev,a)-score(dev,b)||arr.indexOf(a)-arr.indexOf(b))[0];
 const selected=best(pool),targetOnly=best(CANDIDATES),baseline=best(BASE),radius90=qConformal(cal.map(r=>Math.abs(r.actual-r[selected])),.9),radius50=qConformal(cal.map(r=>Math.abs(r.actual-r[selected])),.5);
 // Exploratory conservative envelope: original-scale and log-scale residuals
 // calibrated on the same separate block; wider intervals may not be useful.
 // This modification was considered after observing proxy undercoverage.
 const logErrors=cal.map(r=>Math.abs(Math.log1p(r.actual)-Math.log1p(r[selected])));
 const log90=qConformal(logErrors,.9),log50=qConformal(logErrors,.5);
 function bounds(p,r,l){
   const rawLo=Math.max(0,p-r),rawHi=p+r;
   if(intervalMode==='raw')return [rawLo,rawHi];
   return [Math.max(0,Math.min(rawLo,Math.expm1(Math.log1p(p)-l))),Math.min(1e8,Math.max(rawHi,Math.expm1(Math.log1p(p)+l)))];
 }
 const evaluated=hold.map(r=>{const [lo90,hi90]=bounds(r[selected],radius90,log90),[lo50,hi50]=bounds(r[selected],radius50,log50);return {...r,lo90,hi90,lo50,hi50}});
 const cov90=avg(evaluated.map(r=>+(r.lo90<=r.actual&&r.actual<=r.hi90))),cov50=avg(evaluated.map(r=>+(r.lo50<=r.actual&&r.actual<=r.hi50)));
 const m=score(hold,selected),b=score(hold,baseline),gain=b>0?100*(b-m)/b:0;
 const flags=[],age=(Date.parse(asof)-Date.parse(dates[dates.length-1]))/DAY;
 if(age>14||age<0)flags.push('Stale or future-dated data; no experimental output.');
 if(aux.length&&CONTEXT_CANDIDATES.includes(selected)&&m>=score(hold,targetOnly))flags.push('The context-enhanced candidate did not improve on the target-only model in the final test.');
 if(m>=b)flags.push('The selected candidate did not improve on its development-selected simple benchmark in the holdout.');
 if(cov90<.85)flags.push('The nominal 90% interval contained fewer than 85% of holdout outcomes.');
 if(!Number.isFinite(m)||!Number.isFinite(radius90))flags.push('Numerical quality check failed.');
 if(y.slice(-8).every(v=>v===0))flags.push('Recent series is all zero; the meaning of zero reporting must be reviewed.');
 // No real-facility forward release in this research prototype. A real
 // prospective study requires independent institutional oversight.
 const date=iso(Date.parse(dates[dates.length-1])+h*7*DAY);
 if(mode!=="synthetic")flags.push("Forward research estimate withheld: only the generated fictional example may show a future estimate.");
 if(date<=asof)flags.push('Target date is not in the future.');
 const permitted=mode==="synthetic"&&flags.length===0;
 const next=permitted?predictAt(y,dates,y.length-1,h,aux)[selected]:null;
 const [nextLo,nextHi]=permitted?bounds(next,radius90,log90):[null,null];
 return {n:y.length,metric,h,selected,baseline,split,development:dev,calibration:cal,holdout:evaluated,devScores:pool.map(k=>({model:k,mae:score(dev,k)})),contextCount:aux.length,targetOnlySelected:targetOnly,targetOnlyMAE:score(hold,targetOnly),holdoutMAE:m,baselineMAE:b,holdoutRMSE:rmse(hold.map(r=>r.actual),hold.map(r=>r[selected])),gain,cov90,cov50,radius90,radius50,log90,log50,intervalMode,mean90Width:avg(evaluated.map(r=>r.hi90-r.lo90)),flags,latest:dates[dates.length-1],date,estimate:permitted?next:null,lo:permitted?nextLo:null,hi:permitted?nextHi:null,age,permitted};
}
// Audit-only comparison. Shorter windows are never automatically promoted.
// All windows choose their model on the SAME pre-calibration development block.
function recentWindowForecast(y,dates,origin,h,aux,window){
 if(![26,52].includes(window))throw Error('Unsupported training window.');
 const start=Math.max(0,origin-window+1),end=origin+1;
 return predictAt(y.slice(start,end),dates.slice(start,end),end-start-1,h,aux.map(col=>col.slice(start,end)));
}
function windowDiagnostics(y,dates,h,aux,full){
 const pool=aux.length?CANDIDATES.concat(CONTEXT_CANDIDATES):CANDIDATES;
 const bounds=full.split,origin=Math.min(...[1,2,4].map(k=>temporalSplit(y.length,k).holdout[0]));
 // Common fixed scaling denominator uses only observations available at the earliest
 // final-test origin across all three horizons (the four-week horizon). A constant past series makes scaled error undefined.
 const differences=y.slice(1,origin+1).map((v,i)=>Math.abs(v-y[i])),scale=avg(differences);
 const metric=(rs,name)=>{
  const error=rs.map(r=>r[name]-r.actual),m=avg(error.map(Math.abs));
  return {mae:m,rmse:Math.sqrt(avg(error.map(v=>v*v))),mase:scale>0?m/scale:null,bias:avg(error),n:rs.length};
 };
 const persistence=metric(full.holdout,'persistence');
 const summarize=(name,selection,dev,hold)=>({
  window:name,model:selection,developmentMAE:metric(dev,selection).mae,
  ...metric(hold,selection),persistenceMAE:persistence.mae,
  relativePersistence:persistence.mae>0?100*(1-metric(hold,selection).mae/persistence.mae):null
 });
 const rows=[summarize('Expanding',full.selected,full.development,full.holdout)];
 for(const window of [26,52]){
  const collect=range=>Array.from({length:range[1]-range[0]+1},(_,j)=>{
   const i=range[0]+j;return {origin:i,target:i+h,actual:y[i+h],...recentWindowForecast(y,dates,i,h,aux,window)};
  });
  const dev=collect(bounds.development);
  const selected=[...pool].sort((a,b)=>metric(dev,a).mae-metric(dev,b).mae||pool.indexOf(a)-pool.indexOf(b))[0];
  const hold=collect(bounds.holdout);
  if(hold.some((r,i)=>r.origin!==full.holdout[i].origin||r.target!==full.holdout[i].target||r.actual!==full.holdout[i].actual))throw Error('Unmatched diagnostic cases.');
  rows.push(summarize(window+' weeks',selected,dev,hold));
 }
 const winner=rows.reduce((a,b)=>b.developmentMAE<a.developmentMAE?b:a);
 return {rows,developmentSelectedWindow:winner.window,developmentSelectedModel:winner.model,developmentSelectedMAE:winner.mae,scale:scale>0?scale:null,
  persistenceMAE:persistence.mae,persistenceMASE:persistence.mase,holdoutCases:full.holdout.length,
  selection:'Chronological development only; final scores diagnostic; no change to deployed or forward model.'};
}
// Paired research-only quarterly cadence ablation. t denotes the TARGET
// reporting week; t-12 and t-13 always predate the origin for h=1,2,4.
function quarterlyVisitAt(y,dates,origin,h,visits,aux=[]){
 if(![1,2,4].includes(h)||origin<20||origin>=y.length||visits.length!==y.length)throw Error('Invalid cadence test scope.');
 const first=Math.max(8,13-h),base=[],extended=[],outcomes=[];
 const common=i=>features(y,dates,i,h).concat(aux.length?contextFeatures(aux,i):[]);
 const cadence=i=>[Math.log1p(visits[i+h-12]),Math.log1p(visits[i+h-13])];
 for(let i=first;i+h<=origin;i++){
  const f=common(i);base.push(f);extended.push(f.concat(cadence(i)));outcomes.push(Math.log1p(y[i+h])-Math.log1p(y[i]));
 }
 if(base.length<12)throw Error('Insufficient prior cases for quarterly ablation.');
 const f=common(origin),alpha=aux.length?10:5;
 const inverse=z=>Math.max(0,Math.expm1(clamp(Math.log1p(y[origin])+z,0,Math.log1p(1e8))));
 const a=inverse(fitRidge(base,outcomes,alpha)(f)),b=inverse(fitRidge(extended,outcomes,alpha)(f.concat(cadence(origin))));
 if(!Number.isFinite(a)||!Number.isFinite(b))throw Error('Nonfinite cadence test.');
 return {base:a,cadence:b};
}
function quarterlyVisitDiagnostic(y,dates,h,visits,aux,full){
 if(visits.some(v=>!Number.isFinite(v)||v<0||v>1e8))throw Error('Invalid completed-visit series.');
 const score=range=>{
  const records=Array.from({length:range[1]-range[0]+1},(_,j)=>{
   const i=range[0]+j;return {origin:i,target:i+h,actual:y[i+h],...quarterlyVisitAt(y,dates,i,h,visits,aux)};
  });
  return {records,baseMAE:avg(records.map(r=>Math.abs(r.actual-r.base))),cadenceMAE:avg(records.map(r=>Math.abs(r.actual-r.cadence)))};
 };
 const development=score(full.split.development),hold=score(full.split.holdout);
 if(hold.records.some((r,i)=>r.origin!==full.holdout[i].origin||r.target!==full.holdout[i].target||r.actual!==full.holdout[i].actual))throw Error('Unmatched cadence cases.');
 return {developmentBaseMAE:development.baseMAE,developmentCadenceMAE:development.cadenceMAE,baseMAE:hold.baseMAE,cadenceMAE:hold.cadenceMAE,primaryMAE:full.holdoutMAE,n:hold.records.length,relativeReduction:hold.baseMAE>0?100*(1-hold.cadenceMAE/hold.baseMAE):null,developmentChoice:development.cadenceMAE<development.baseMAE?'quarterly':'base',status:'Diagnostic only; no automatic promotion or forward output.'};
}
if(typeof module!=='undefined')module.exports={SCHEMA,MIN_WEEKS,MAX_WEEKS,CANDIDATES,CONTEXT_CANDIDATES,MODEL_NAMES,parseCSV,synthetic,temporalSplit,predictAt,analyzeFacility,analyzeSeries,features,fitRidge,fitBoost,recentWindowForecast,windowDiagnostics,quarterlyVisitAt,quarterlyVisitDiagnostic};

/* Facility research workflow: strict single-series inputs, never operational output. */
'use strict';
const METRICS={
 ed_arrivals:{label:'Emergency department arrivals',unit:'arrivals',description:'Total ED arrivals during each finalized reporting week.'},
 weekly_admissions:{label:'Inpatient admissions',unit:'admissions',description:'Total inpatient admissions during each finalized reporting week.'},
 inpatient_beds_used_avg:{label:'Average occupied inpatient beds',unit:'beds',decimal:true,description:'Weekly average occupied inpatient beds, not licensed capacity or required beds.'},
 appointments_requested:{label:'Appointment requests',unit:'requests',description:'Total requests recorded during each finalized reporting week.'},
 visits_completed:{label:'Completed visits',unit:'visits',description:'Total completed visits during each finalized reporting week.'},
 worked_staff_hours:{label:'Observed staff hours worked',unit:'hours',decimal:true,description:'Actual aggregate hours worked, across a stable team scope. Not hours needed.'},
 consumable_units_used:{label:'Observed non-medication consumable use',unit:'units',description:'Observed units used of one consistently defined routine non-medication item. Not purchase quantities.'},
 stockout_incidents:{label:'Recorded stockout incidents',unit:'incidents',description:'Count observed stockout incidents for a consistently defined non-medication item or item group. Not an inventory order or shortage recommendation.'},
 unfilled_staff_hours:{label:'Recorded unfilled staff hours',unit:'hours',decimal:true,description:'Observed unfilled hours against a stable, institution-defined schedule. Not a recommendation for staffing levels.'}
};
const SETTINGS={hospital:['ed_arrivals','weekly_admissions','inpatient_beds_used_avg','worked_staff_hours','consumable_units_used','stockout_incidents','unfilled_staff_hours'],clinic:['appointments_requested','visits_completed','worked_staff_hours','consumable_units_used','stockout_incidents','unfilled_staff_hours']};
function localReviewDate(d=new Date()){
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function lastClosedSaturday(asof){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(asof)||!Number.isFinite(Date.parse(asof))||iso(Date.parse(asof))!==asof)throw Error('Invalid review date.');
 const d=new Date(asof+'T00:00:00Z');
 return iso(+d-(((d.getUTCDay()+1)%7)||7)*DAY);
}
function metricSpec(metric){if(!Object.prototype.hasOwnProperty.call(METRICS,metric))throw Error('Unknown aggregate measure.');return METRICS[metric]}
function parseSeriesCSV(text,metric,asof=localReviewDate()){
 const spec=metricSpec(metric),closed=lastClosedSaturday(asof);
 if(typeof text!=='string'||text.length>1_000_000)throw Error('CSV exceeds 1 MB.');
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 const split=line=>line.split(',').map(x=>x.trim().replace(/^"([^"]*)"$/,'$1'));
 const header=split(lines.shift()||'').join(',');
 let rows;
 if(header===SCHEMA.join(',')&&SCHEMA.includes(metric)){
  rows=parseCSV(text,closed).map(r=>[r[0],r[SCHEMA.indexOf(metric)]]);
 }else{
  if(header!=='week_ending,'+metric)throw Error('Use the exact two columns in the selected measure’s CSV template. No identifiers or extra fields.');
  if(lines.length<MIN_WEEKS||lines.length>MAX_WEEKS)throw Error('Provide 96 to 260 finalized, consecutive reporting weeks.');
  rows=lines.map((line,i)=>{
   const [d,v,...rest]=split(line);
   if(rest.length||!validDate(d)||d>closed)throw Error('Invalid date, unfinished reporting week, or column count in row '+(i+2)+'.');
   if(!/^\d+(\.\d{1,3})?$/.test(v||'')||!Number.isFinite(+v)||+v>1e8||(!spec.decimal&&!Number.isInteger(+v)))throw Error('Invalid aggregate in row '+(i+2)+'. Use a nonnegative '+(spec.decimal?'number (up to 3 decimal places)':'whole number')+'.');
   return [d,+v];
  }).sort((a,b)=>a[0].localeCompare(b[0]));
 }
 if(rows.some((r,i)=>i>0&&Date.parse(r[0])-Date.parse(rows[i-1][0])!==7*DAY))throw Error('Reporting weeks must be unique and consecutive. Missing weeks cannot be replaced with zero.');
 return rows;
}
function syntheticSeries(metric,asof=localReviewDate(),n=112){
 metricSpec(metric);
 const src=synthetic(lastClosedSaturday(asof),n);
 return src.map((r,i)=>{
  let value=SCHEMA.includes(metric)?r[SCHEMA.indexOf(metric)]:metric==='ed_arrivals'?Math.round(r[1]*3.7+((i*7)%23)):metric==='weekly_admissions'?Math.round(r[2]*1.2+((i*11)%9)):metric==='inpatient_beds_used_avg'?Math.round((r[2]*.85+15)*10)/10:metric==='stockout_incidents'?Math.max(0,Math.round(1.1+1.4*Math.sin(i*2*Math.PI/26)+(i*11%5)*.45)):Math.max(0,Math.round(9+8*Math.sin(i*2*Math.PI/52)+(i*13%7)*1.5));
  return [r[0],value];
 });
}
function serializeSeries(metric,rows=[]){metricSpec(metric);return 'week_ending,'+metric+'\n'+rows.map(r=>r.join(',')).join('\n')+(rows.length?'\n':'')}
function runReview(rows,metric,h,asof,source){
 if(!['synthetic','local'].includes(source))throw Error('Unrecognized research source.');
 // Revalidate all fields at the moment of computation; local forward estimates are never released.
 const clean=parseSeriesCSV(serializeSeries(metric,rows),metric,asof);
 return analyzeSeries(clean.map(r=>r[1]),clean.map(r=>r[0]),metric,h,asof,source==='synthetic'?'synthetic':'historical');
}
if(typeof module!=='undefined')module.exports={METRICS,SETTINGS,localReviewDate,lastClosedSaturday,parseSeriesCSV,syntheticSeries,serializeSeries,runReview};

// Optional, narrowly defined aggregate predictors. Imported inputs remain local
// and only enable historical research; no individual or demographic records.
const CONTEXT_OPTIONS={
 temperature_c:{label:'Average outdoor temperature',unit:'°C',min:-90,max:65,decimal:true,description:'Historical weekly mean temperature for a consistent public weather region.'},
 precipitation_mm:{label:'Weekly precipitation',unit:'mm',min:0,max:2500,decimal:true,description:'Historical weekly total precipitation from the same public weather region.'},
 closure_days:{label:'Recorded closure days',unit:'days',min:0,max:7,description:'Days the facility was closed in each completed week.'},
 community_resp_rate:{label:'Community respiratory admission rate',unit:'per 100,000',min:0,max:100000,decimal:true,description:'Historical public health surveillance for a consistent catchment area.'},
 other_service_volume:{label:'Other aggregate service volume',unit:'visits',min:0,max:1e8,description:'Historical weekly totals from a distinct service; never individual records or the target itself.'},
 available_service_hours:{label:'Recorded service hours available',unit:'hours',min:0,max:1e8,decimal:true,description:'Historical aggregate service availability; not a future roster or recommended staffing level.'},
 scheduled_visit_total:{label:'Historical scheduled visits',unit:'visits',min:0,max:1e8,description:'Historical weekly total of scheduled visits; no individual bookings or future schedules.'},
 scheduled_staff_hours_total:{label:'Historical scheduled staff hours',unit:'hours',min:0,max:1e8,decimal:true,description:'Historical finalized aggregate hours scheduled; no roster or worker details.'},
 nonmed_inventory_onhand:{label:'Historical non-medication inventory',unit:'units',min:0,max:1e8,description:'Historical end-of-week units on hand for one consistently defined routine non-medication item.'},
 nonmed_units_received:{label:'Historical non-medication units received',unit:'units',min:0,max:1e8,description:'Actual units received during completed weeks; not future orders or medication stock.'},
 holiday_days:{label:'Historical holiday days',unit:'days',min:0,max:7,description:'Public holiday count in the completed reporting week.'},
 high_aqi_days:{label:'Historical poor air quality days',unit:'days',min:0,max:7,description:'Completed-week days above AQI 100 in a consistent public region.'},
 completed_visits_total:{label:'Historical completed visits',unit:'visits',min:0,max:1e8,description:'Finalized weekly completed visits for a distinct, consistently defined service. No encounter records. Used in a paired quarterly-cadence test.'},
 regional_initial_claims:{label:'Regional initial unemployment claims',unit:'claims',min:0,max:1e8,description:'Finalized historical weekly initial unemployment claim count for one consistent region and publication vintage; not a direct measure of clinic vacancies.'},
 nonmed_supplier_lead_days:{label:'Historical supplier lead time',unit:'days',min:0,max:3650,decimal:true,description:'Mean completed delivery lead time (days) for one consistent routine non-medication item group. Omit if no reliable historical deliveries; never substitute missing weeks with zero.'}
};
const GOALS={demand:['ed_arrivals','weekly_admissions','inpatient_beds_used_avg','appointments_requested','visits_completed'],supplies:['consumable_units_used','stockout_incidents'],workforce:['worked_staff_hours','unfilled_staff_hours']};
SETTINGS.ngo=[...SETTINGS.clinic];
function contextAllowed(key,metric){
 if(key==='completed_visits_total')return GOALS.demand.includes(metric)&&metric!=='visits_completed';
 if(key==='regional_initial_claims')return GOALS.workforce.includes(metric);
 if(key==='nonmed_supplier_lead_days')return GOALS.supplies.includes(metric);
 return true;
}
function contextKeys(keys,metric=null){
 if(!Array.isArray(keys)||keys.length>3||new Set(keys).size!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(CONTEXT_OPTIONS,k)))throw Error('Choose at most three distinct supported context variables.');
 if(metric&&keys.some(k=>!contextAllowed(k,metric)))throw Error('A selected aggregate context field does not match this research measure.');
 return keys;
}
function serializeStudy(metric,keys=[],rows=[]){
 metricSpec(metric);contextKeys(keys,metric);
 return ['week_ending',metric,...keys].join(',')+'\n'+rows.map(r=>r.join(',')).join('\n')+(rows.length?'\n':'');
}
function parseStudyCSV(text,metric,keys=[],asof=localReviewDate()){
 contextKeys(keys,metric);
 if(!keys.length)return parseSeriesCSV(text,metric,asof);
 if(typeof text!=='string'||text.length>1_000_000)throw Error('CSV exceeds 1 MB.');
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/),split=line=>line.split(',').map(x=>x.trim().replace(/^"([^"]*)"$/,'$1'));
 const header=split(lines.shift()||'');
 if(header.join(',')!==['week_ending',metric,...keys].join(','))throw Error('Use the exact selected columns from the new template, in order. Never include identifiers or extra fields.');
 if(lines.length<MIN_WEEKS||lines.length>MAX_WEEKS)throw Error('Provide 96 to 260 consecutive finalized reporting weeks.');
 const parsed=lines.map((line,i)=>{
  const fields=split(line);
  if(fields.length!==2+keys.length)throw Error('Incorrect column count in row '+(i+2)+'.');
  const context=keys.map((key,j)=>{
   const spec=CONTEXT_OPTIONS[key],v=fields[j+2];
   if(!/^-?\d+(\.\d{1,3})?$/.test(v)||!Number.isFinite(+v)||+v<spec.min||+v>spec.max||(!spec.decimal&&!Number.isInteger(+v)))throw Error('Invalid '+spec.label+' in row '+(i+2)+'.');
   return +v;
  });
  return [fields[0],fields[1],...context];
 }).sort((a,b)=>a[0].localeCompare(b[0]));
 const base=parseSeriesCSV(serializeSeries(metric,parsed.map(r=>r.slice(0,2))),metric,asof);
 const rows=base.map((r,i)=>[...r,...parsed[i].slice(2)]);
 for(let j=0;j<keys.length;j++)if(rows.every(r=>r[1]===r[2+j]))throw Error('A context column exactly duplicates the target. Choose a distinct measure.');
 return rows;
}
function syntheticStudy(metric,keys=[],asof=localReviewDate(),n=112){
 contextKeys(keys,metric);
 return syntheticSeries(metric,asof,n).map((r,i)=>{
  const v={temperature_c:Math.round((13+14*Math.sin((i-13)*2*Math.PI/52.18))*10)/10,precipitation_mm:Math.round((10+(i*17%27)+7*Math.sin(i*2*Math.PI/26))*10)/10,closure_days:i%13===0?1:0,community_resp_rate:Math.round((9+7*Math.cos(i*2*Math.PI/52.18)+(i*3%5))*10)/10,other_service_volume:Math.round(108+i*.3+12*Math.sin(i*2*Math.PI/52)+(i*7%13)),available_service_hours:Math.round(280+(i*13%31)),scheduled_visit_total:Math.round(220+.5*i+18*Math.cos(i*2*Math.PI/52)+i%7),scheduled_staff_hours_total:Math.round(350+i*.7+i%9),nonmed_inventory_onhand:Math.round(650+120*Math.cos(i*2*Math.PI/13)+(i%5)*12),nonmed_units_received:i%4===0?500:0,holiday_days:i%13===0?1:0,high_aqi_days:i%17===0?2:0,completed_visits_total:Math.round(140+i*.4+24*Math.cos(i*2*Math.PI/13)+(i%7)),regional_initial_claims:Math.round(400+45*Math.sin(i*2*Math.PI/26)+(i*13%43)),nonmed_supplier_lead_days:Math.round((9+2.5*Math.cos(i*2*Math.PI/26)+(i%5)*.7)*10)/10};
  return [...r,...keys.map(k=>v[k])];
 });
}
function runStudy(rows,metric,h,asof,source,keys=[],diagnostics=false){
 if(!['synthetic','local'].includes(source))throw Error('Unrecognized research source.');
 const clean=parseStudyCSV(serializeStudy(metric,keys,rows),metric,keys,asof);
 const y=clean.map(r=>r[1]),dates=clean.map(r=>r[0]),aux=keys.map((_,j)=>clean.map(r=>r[j+2]));
 const result=analyzeSeries(y,dates,metric,h,asof,source==='synthetic'?'synthetic':'historical','envelope',aux);
 if(diagnostics){try{result.windowDiagnostics=windowDiagnostics(y,dates,h,aux,result)}catch{
  result.windowDiagnostics=null;result.flags.push('Recent-window diagnostic failed; no fictional future estimate.');result.permitted=false;result.estimate=result.lo=result.hi=null;
 }}
 if(diagnostics&&(metric==='visits_completed'||keys.includes('completed_visits_total'))){
  const visits=metric==='visits_completed'?y:aux[keys.indexOf('completed_visits_total')];
  try{result.cadenceDiagnostic=quarterlyVisitDiagnostic(y,dates,h,visits,aux,result)}catch{
   result.cadenceDiagnostic=null;result.flags.push('Quarterly cadence diagnostic unavailable; fictional forward estimate withheld.');result.permitted=false;result.estimate=result.lo=result.hi=null;
  }
 }
 return result;
}

(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const write = (id, text) => { get(id).textContent = text; };
  const click = (id, fn) => get(id).addEventListener('click', fn);
  const steps = Array.from(document.querySelectorAll('section'));
  const labels = Array.from(document.querySelectorAll('ol li'));
  const picks=[];let example;
  function show(index) {
    steps.forEach((panel, i) => {
      panel.hidden = i !== index;
      if (i === index) labels[i].setAttribute('aria-current', 'step');
      else labels[i].removeAttribute('aria-current');
    });
    steps[index].querySelector('h2').focus();
  }
  let ticket=0;
function reset(){
  ticket++;
  get('metric').selectedIndex=0;get('horizon').selectedIndex=0;
  example=null;
  picks.forEach(menu=>menu.selectedIndex=0);
  for(const id of ['progress'])write(id,'');
  get('run').disabled=false;
  get('metric').disabled=get('horizon').disabled=false;
  document.querySelectorAll('details').forEach(d=>d.open=false);
}
const fmt=n=>Number(n).toFixed(2);
function render(metric,h){
  const asof='2026-12-27', rows=syntheticStudy(metric,[],asof,112);
  const r=runStudy(rows,metric,h,asof,'synthetic',[],true);
  const spec=METRICS[metric],u=spec.unit, m=r.holdoutMAE,b=r.baselineMAE;
  if(r.holdout.length!==16||![m,b,r.cov90].every(Number.isFinite))throw Error('Invalid comparison');
  example={name:spec.label+' · '+h+' week'+(h===1?'':'s')+' ahead'};
  write('resultTitle',example.name);
  write('story','Fictional clinic · Simulation date '+asof+'. Repeating the same test reuses the same fictional history. '+spec.description+' We compared '+MODEL_NAMES[r.selected]+' with a simple baseline, '+MODEL_NAMES[r.baseline]+'.');
  write('verdict',r.selected===r.baseline?'The engine chose the simple baseline itself. The predictions match.':fmt(m)===fmt(b)?'The average misses are equal at the precision shown.':(m<b?'The selected model':'The simple baseline')+' had the smaller average miss by '+fmt(Math.abs(b-m))+' '+u+'.');
  get('bars').replaceChildren();
  for(const [label,val] of [['Selected model',m],['Simple baseline',b]]){
    const el=document.createElement('p'),bar=document.createElement('progress');
    el.textContent=label+' · '+fmt(val)+' '+u;
    bar.max=Math.max(m,b,0.001);bar.value=val;bar.setAttribute('aria-hidden','true');
    el.append(bar);get('bars').append(el);
  }
  const hits=r.holdout.filter(o=>o.actual>=o.lo90&&o.actual<=o.hi90).length;
  write('coverage','The range targeting 90% coverage included '+hits+' of 16 actual fictional values. The goal is about 9 in 10 over many cases. Sixteen tests are too few to guarantee that rate.');
  write('forecast',r.permitted?'Fictional estimate for '+r.date+' · '+fmt(r.estimate)+' '+u+' (target 90% range '+fmt(r.lo)+' to '+fmt(r.hi)+').':'No next estimate shown. The example did not pass every forecast check.');
  write('flags',r.flags.join(' '));
  write('how','Fixed simulation date: '+asof+'. At each test point, the engine uses only earlier available values. Model selection and range calibration use separate earlier periods.');
  write('units','All values in '+u+'. Scroll sideways on small screens.');
  get('weeks').replaceChildren();
  for(const o of r.holdout){
    const tr=document.createElement('tr');
    for(const value of [rows[o.target][0],fmt(o.actual),fmt(o[r.selected]),fmt(o[r.baseline]),fmt(o.lo90)+' – '+fmt(o.hi90)]){
      const cell=document.createElement('td');cell.textContent=value;tr.append(cell);
    }
    get('weeks').append(tr);
  }
  show(1);
}
click('run',()=>{
 const metric=get('metric').value,h=Number(get('horizon').value);
 if(!['visits_completed','appointments_requested','worked_staff_hours','consumable_units_used'].includes(metric)||![1,2,4].includes(h))return;
 const id=++ticket;
 get('run').disabled=get('metric').disabled=get('horizon').disabled=true;
 write('progress','Testing fictional weeks…');
 setTimeout(()=>{
   if(id!==ticket)return;
   try{render(metric,h);write('progress','')}
   catch{reset();write('progress','The comparison could not be calculated. Try another test or reload the page.')}
   finally{get('run').disabled=get('metric').disabled=get('horizon').disabled=false}
 },40);
});
click('next',()=>show(2));click('back', () => show(1));
  click('again', () => { reset(); show(0); });
  click('clear', () => { reset(); show(0); });
  window.addEventListener('pagehide', () => { reset(); steps.forEach((panel, i) => { panel.hidden = i !== 0; }); });
  window.addEventListener('pageshow', e => { if (e.persisted) { reset(); show(0); } });
  get('fallback').hidden = true;
  get('flow').hidden = false;
})();

})();
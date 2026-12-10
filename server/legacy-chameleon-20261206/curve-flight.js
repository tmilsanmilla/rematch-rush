const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function curveProgress(flight){return clamp(1-flight.left/flight.duration,0,1);}
export function curvePoint(flight,t){
 t=clamp(t,0,1);const dx=flight.target.x-flight.origin.x,dy=flight.target.y-flight.origin.y,n=Math.hypot(dx,dy)||1,bend=Math.sin(Math.PI*t)*flight.bend,height=flight.height??35;
 return{x:flight.origin.x+dx*t-dy/n*bend,y:flight.origin.y+dy*t+dx/n*bend,z:Math.sin(Math.PI*t)*height};
}
export function curveVelocity(flight,t){
 const dx=flight.target.x-flight.origin.x,dy=flight.target.y-flight.origin.y,n=Math.hypot(dx,dy)||1,bend=Math.PI*Math.cos(Math.PI*t)*flight.bend;
 return{vx:(dx-dy/n*bend)/flight.duration,vy:(dy+dx/n*bend)/flight.duration,vz:Math.PI*Math.cos(Math.PI*t)*(flight.height??35)/flight.duration};
}
// First future crossing of a vertical plane, even for a strongly bending shot.
// Bounded subdivision + bisection avoids stale straight-line keeper prediction.
export function curveCrossing(flight,x){
 const start=curveProgress(flight),span=1-start;if(span<=0&&!flight.continueFlight)return null;
 let a=start,pa=curvePoint(flight,a);
 for(let i=1;i<=24;i++){
  const b=start+span*i/24,pb=curvePoint(flight,b);
  if((pa.x-x)*(pb.x-x)<=0&&Math.abs(pb.x-pa.x)>1e-8){let lo=a,hi=b,left=pa.x-x;for(let j=0;j<10;j++){const mid=(lo+hi)/2,value=curvePoint(flight,mid).x-x;if(left*value<=0)hi=mid;else{lo=mid;left=value;}}const t=(lo+hi)/2;return{...curvePoint(flight,t),t,remaining:(t-start)*flight.duration};}
  a=b;pa=pb;
 }
 if(flight.continueFlight){const end=curvePoint(flight,1),velocity=curveVelocity(flight,1),tail=(x-end.x)/(velocity.vx||1);if(tail>=0&&tail<=3)return{x,y:end.y+velocity.vy*tail,z:0,t:1,remaining:(1-start)*flight.duration+tail};}
 return null;
}
export function passiveCurve(ball,aim,bend,height=0){
 // Preserve the actual released direction (including dispersion) and power.
 // A passive must not replace a weak/misaligned release with a perfect shot.
 const speed=Math.hypot(ball.vx,ball.vy)||1,range=Math.min(1600,Math.hypot(aim.x-ball.x,aim.y-ball.y));
 const target={x:clamp(ball.x+ball.vx/speed*range,0,1200),y:clamp(ball.y+ball.vy/speed*range,0,700)},distance=Math.hypot(target.x-ball.x,target.y-ball.y);
 const duration=clamp(distance/speed,.08,3.5);
 return{origin:{x:ball.x,y:ball.y},target,duration,left:duration,bend:Math.sign(bend)*Math.min(Math.abs(bend),distance*(height>0?.28:.18)),height,continueFlight:true};
}

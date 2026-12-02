// Same scene units as the 1.70-high pedestrian in InstancedTrafficAgents.
export const MASCOT_HEIGHT = 3 * 1.70;

// Model coordinates before CityModel applies the shared campus offset.
export const mascotWalks = [
  {id:"chongjang", name:"총장이", start:[60.48,-274.07], end:[64.04,-287.60], surface:.018, speed:.95, phase:2},
  {id:"usong", name:"우송이", start:[210.42,-165.95], end:[225.80,-161.82], surface:.008, speed:.79, phase:12},
  {id:"cherini", name:"체리니", start:[178.40,-186.65], end:[184.15,-178.61], surface:.008, speed:.88, phase:15},
];

// On a late frame, show the next small step instead of catching up in one jump.
export const walkFrameTime = dt => Math.min(dt, 1/20);

export function walkPose(route,time) {
  const [x,z] = route.start;
  const dx = route.end[0]-x, dz = route.end[1]-z;
  const length = Math.hypot(dx,dz);
  const ramp = .45;
  const duration = length / route.speed + ramp;
  const turnDuration = 1.4;
  const halfCycle = duration + turnDuration;
  const t = time % (2*halfCycle);
  const returning = t >= halfCycle;
  const legTime = t % halfCycle;
  const turn = Math.max(0,(legTime-duration)/turnDuration);
  const easedTurn = turn*turn*(3-2*turn);
  const walking = Math.min(legTime,duration);
  const remaining = duration-walking;
  let distance = route.speed*(walking-ramp/2);
  if (walking < ramp) distance = route.speed*walking*walking/(2*ramp);
  else if (remaining < ramp) distance = length-route.speed*remaining*remaining/(2*ramp);
  const along = distance/length;
  const p = returning ? 1-along : along;
  const stride = Math.sin(along * Math.PI * 2 * Math.round(length/1.8));
  const completedLegs = Math.floor(time/halfCycle);
  return {x:x+dx*p,z:z+dz*p,yaw:Math.atan2(dx,dz)+(completedLegs+easedTurn)*Math.PI,stride};
}

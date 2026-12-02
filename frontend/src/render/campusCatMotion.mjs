import { MathUtils } from "three";
import { sampleHeight } from "../terrain/heightfield.mjs";

const TAU = Math.PI * 2;

// One lap starts and ends facing the same way. The easing gives the paws time
// to take the weight before departure and to settle before the next rest.
export function poseCampusCat(root, joints, cat, field, time) {
  const rest = cat.resting ? 14 : 5;
  const lap = 16;
  const u = Math.max(0, (time % (rest + lap) - rest) / lap);
  const progress = u - Math.sin(TAU * u) / TAU;
  const angle = TAU * progress;
  const walk = MathUtils.smoothstep(u, 0, .12) * (1 - MathUtils.smoothstep(u, .88, 1));
  const forward = 1.1 * Math.sin(angle);
  const radius = cat.acrossRadius ?? .59;
  const across = radius * (1 - Math.cos(angle));
  const x = cat.x + Math.sin(cat.yaw)*forward + Math.cos(cat.yaw)*across;
  const z = cat.z + Math.cos(cat.yaw)*forward - Math.sin(cat.yaw)*across;
  const height = sampleHeight(field,x,z);
  if (height === null) return;
  root.position.set(x, height + (cat.pavingHeight ?? 0), z);
  root.rotation.y = cat.yaw + Math.atan2(radius*Math.sin(angle), 1.1*Math.cos(angle));
  const phase = angle * 16;
  const bob = .012 * walk * Math.sin(phase)**2;
  const blend = (idle, active) => MathUtils.lerp(idle, active, walk);
  const low = cat.resting;
  joints.body.position.set(0, blend(low ? .172 : .30, .29) + bob, blend(low ? -.04 : -.025, -.028));
  joints.body.rotation.x = blend(low ? 1.31 : .15, 1.15);
  joints.head.position.set(0, blend(low ? .33 : .57, .415) + bob, blend(low ? .245 : .103, .246));
  joints.head.rotation.set(.035*Math.cos(time*1.1), .17*Math.sin(time*.92)*(1-walk), .025*Math.sin(time*.83));
  const blink = MathUtils.smoothstep(Math.abs((time % 4.3)-2.2), 0, .12);
  joints.eyes.scale.y = blend(low ? .15 : 1, 1) * (.16+.84*blink);
  joints.tail.position.set(0, blend(low ? .132 : .143, .284) + bob, blend(low ? -.22 : -.17, -.238));
  joints.tail.rotation.set(-.07 - walk*.42, .11*Math.sin(time*1.9) - walk*1.68, .04*Math.cos(time*1.5));

  for (const [i, leg] of joints.legs.entries()) {
    const front = i % 2 === 0;
    const side = i < 2 ? -1 : 1;
    const swing = Math.sin(phase + (front ? 0 : Math.PI*.82) + (side > 0 ? Math.PI : 0));
    const length = blend(low ? .44 : (front ? 1 : .75), 1);
    const tilt = walk*.54*swing;
    leg.position.set(side*(front ? .077 : .115), .288*length*Math.cos(tilt) + walk*.035*Math.max(0,swing),
      blend(front ? (low ? .214 : .103) : -.085, front ? .15 : -.182));
    leg.scale.y = length;
    leg.rotation.x = tilt;
  }
}

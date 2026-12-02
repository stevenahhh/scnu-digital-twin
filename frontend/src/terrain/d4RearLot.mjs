/** Model coordinates along the hillside edge and the D4 rear drive, in perimeter order. */
const boundary = [
  [34,-299.4], [39.6,-301.1], [44.3,-299.9], [39.1,-280.9],
  [34.8,-265.5], [31.6,-243.8], [30,-237.6], [22.3,-256.9],
];

export function rearLotHeight(x,z,height) {
  if (x<18 || x>49 || z< -306 || z> -233) return height;
  let inside=false, edgeDistance=Infinity;
  for(let i=0,j=boundary.length-1;i<boundary.length;j=i++) {
    const [ax,az]=boundary[j], [bx,bz]=boundary[i];
    if ((az>z)!==(bz>z) && x<(bx-ax)*(z-az)/(bz-az)+ax) inside=!inside;
    const dx=bx-ax,dz=bz-az;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
    edgeDistance=Math.min(edgeDistance, Math.hypot(x-ax-t*dx,z-az-t*dz));
  }
  // Mild longitudinal grade; ease back into the original hillside over four scene units.
  const w=inside ? 1 : Math.max(0,1-edgeDistance/4);
  const plane=36.91+.008*(z+297);
  return height+(plane-height)*w*w*(3-2*w);
}

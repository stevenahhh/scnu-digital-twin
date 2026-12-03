import { CanvasTexture, Sprite, SpriteMaterial, SRGBColorSpace } from "three";

// Keep the short dark chip, white pin and screen-space type of the campus mascots.
export function personNamePin(name, detail = "") {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const font = '600 12px "Wanted Sans Variable", "Malgun Gothic", sans-serif';
  ctx.font = font;
  const width = Math.max(53,Math.ceil(Math.max(ctx.measureText(name).width,ctx.measureText(detail).width))+16);
  const height = detail ? 48 : 32;
  canvas.width = width*3;
  canvas.height = height*3;
  ctx.scale(3,3);
  ctx.beginPath();
  ctx.roundRect(1,1,width-2,height-12,8);
  ctx.fillStyle = "#20262b"; ctx.fill();
  ctx.strokeStyle = "#dce4e5"; ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(width/2,height-11); ctx.lineTo(width/2,height-3); ctx.stroke();
  ctx.beginPath(); ctx.arc(width/2,height-3,2,0,2*Math.PI);
  ctx.fillStyle = "#f8fafc"; ctx.fill();
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = font;
  ctx.fillText(name,width/2,11.5);
  if (detail) {
    ctx.fillStyle = "#dce4e5"; ctx.fillText(detail,width/2,28);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const pin = new Sprite(new SpriteMaterial({map:texture,sizeAttenuation:false,depthWrite:false,toneMapped:false,fog:false}));
  pin.name = name+" 이름표";
  pin.userData.labelSize = [width,height];
  pin.center.set(.5,0);
  // R3F dispatches ray hits even on invisible sprites. A hidden speech variant
  // must never intercept a click on the person, a building, or another label.
  pin.scale.set(0,0,1);
  pin.raycast = function(raycaster,hits) {
    if(this.visible && this.parent?.visible && this.scale.x>0)Sprite.prototype.raycast.call(this,raycaster,hits);
  };
  return pin;
}

export function sizeNamePin(pin,camera,viewportHeight) {
  const pixel = (camera.isOrthographicCamera ? camera.top-camera.bottom : 2*Math.tan(camera.fov*Math.PI/360)) /
    (camera.zoom*viewportHeight);
  const [w,h] = pin.userData.labelSize;
  pin.scale.set(w*pixel,h*pixel,1);
}

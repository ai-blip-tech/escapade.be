// A photographed swatch contains its own lighting and unmatched edges. Repeating
// it directly creates a visible square grid on a 3D product. Keep the mean colour
// and fine grain, remove broad photographic shading, then join opposite edges.
export function continuousSwatchPixels(rgba, width, height, { radius = 48, seam = 64, detail = .85 } = {}) {
  if (rgba.length !== width * height * 4 || width < 2 || height < 2) throw new Error('Invalid swatch image.');
  const r = Math.max(1,Math.min(Math.round(radius),Math.floor((Math.min(width,height)-1)/2)));
  const diameter = r*2+1, horizontal = new Float32Array(width*height*3), mean = [0,0,0];
  for (let y=0;y<height;y++) {
    const sums=[0,0,0];
    for (let x=-r;x<=r;x++) for (let c=0;c<3;c++) sums[c]+=rgba[(y*width+(x+width)%width)*4+c];
    for (let x=0;x<width;x++) {
      const pixel=y*width+x;
      for(let c=0;c<3;c++) {
        horizontal[pixel*3+c]=sums[c]/diameter;
        mean[c]+=rgba[pixel*4+c];
        sums[c]+=rgba[(y*width+(x+r+1)%width)*4+c]-rgba[(y*width+(x-r+width)%width)*4+c];
      }
    }
  }
  for(let c=0;c<3;c++) mean[c]/=width*height;
  const result = new Uint8ClampedArray(rgba.length);
  for(let x=0;x<width;x++) {
    const sums=[0,0,0];
    for(let y=-r;y<=r;y++) for(let c=0;c<3;c++) sums[c]+=horizontal[(((y+height)%height)*width+x)*3+c];
    for(let y=0;y<height;y++) {
      const pixel=y*width+x;
      for(let c=0;c<3;c++) {
        result[pixel*4+c]=mean[c]+(rgba[pixel*4+c]-sums[c]/diameter)*detail;
        sums[c]+=horizontal[(((y+r+1)%height)*width+x)*3+c]-horizontal[(((y-r+height)%height)*width+x)*3+c];
      }
      result[pixel*4+3]=rgba[pixel*4+3];
    }
  }
  const blendPair=(a,b,weight)=>{
    for(let c=0;c<3;c++) {
      const left=result[a+c],right=result[b+c];
      result[a+c]=left+(right-left)*weight; result[b+c]=right+(left-right)*weight;
    }
  };
  const band=Math.max(1,Math.min(Math.round(seam),Math.floor(Math.min(width,height)/4)));
  for(let offset=0;offset<band;offset++) {
    const t=offset/band,weight=.5*(1-t*t*(3-2*t));
    for(let y=0;y<height;y++) blendPair((y*width+offset)*4,(y*width+width-1-offset)*4,weight);
  }
  for(let offset=0;offset<band;offset++) {
    const t=offset/band,weight=.5*(1-t*t*(3-2*t));
    for(let x=0;x<width;x++) blendPair((offset*width+x)*4,((height-1-offset)*width+x)*4,weight);
  }
  return result;
}

export function prepareContinuousSwatch(texture, upholstery) {
  const image=texture.image,canvas=document.createElement('canvas');
  canvas.width=image.naturalWidth||image.width;canvas.height=image.naturalHeight||image.height;
  const context=canvas.getContext('2d',{willReadFrequently:true});
  context.drawImage(image,0,0);
  const pixels=context.getImageData(0,0,canvas.width,canvas.height);
  pixels.data.set(continuousSwatchPixels(pixels.data,canvas.width,canvas.height,{detail:upholstery.kind==='leather'?.75:.85}));
  context.putImageData(pixels,0,0);
  texture.image=canvas;texture.needsUpdate=true;
  return texture;
}

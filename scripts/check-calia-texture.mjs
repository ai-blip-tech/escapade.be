import assert from 'node:assert/strict';
import { continuousSwatchPixels } from '../dist/calia-texture.mjs';
const width=128,height=128,input=new Uint8ClampedArray(width*height*4);
for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
  const i=(y*width+x)*4,lighting=30*(x/(width-1)-.5)+20*(y/(height-1)-.5),grain=((x+y)%2?4:-4);
  [105,74,48].forEach((value,c)=>input[i+c]=value+lighting+grain);input[i+3]=255;
}
const result=continuousSwatchPixels(input,width,height,{radius:12,seam:12});
for(let y=0;y<height;y++) for(let c=0;c<4;c++) assert.equal(result[(y*width)*4+c],result[(y*width+width-1)*4+c],'left/right seam');
for(let x=0;x<width;x++) for(let c=0;c<4;c++) assert.equal(result[x*4+c],result[((height-1)*width+x)*4+c],'top/bottom seam');
const mean=(data,c,x0=0,x1=width)=>{
 let sum=0;for(let y=0;y<height;y++)for(let x=x0;x<x1;x++)sum+=data[(y*width+x)*4+c];return sum/(height*(x1-x0));
};
for(let c=0;c<3;c++)assert.ok(Math.abs(mean(result,c)-mean(input,c))<1,'retain original sample colour');
const unevenness=data=>Math.abs(mean(data,0,16,48)-mean(data,0,80,112));
assert.ok(unevenness(result)<unevenness(input)*.1,'remove large photographic lighting differences');
assert.ok(Math.abs(result[(64*width+64)*4]-result[(64*width+65)*4])>3,'retain fine grain');
const flat=new Uint8ClampedArray(width*height*4);
for(let i=0;i<flat.length;i+=4){flat[i]=105;flat[i+1]=74;flat[i+2]=48;flat[i+3]=255;}
assert.deepEqual(continuousSwatchPixels(flat,width,height),flat,'do not alter a uniform swatch');
assert.throws(()=>continuousSwatchPixels(new Uint8Array(4),128,128),/Invalid swatch/);
console.log('PASS: seamless opposite edges, stable source colour, removal of photographic shading, retained fine grain and unchanged uniform swatches.');

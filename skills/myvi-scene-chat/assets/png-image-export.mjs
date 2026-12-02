import {launchStoryboardBrowser} from './png-browser.mjs';

const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);

export function createPngImageEncoder(){
  let browser,page;
  return {
    async encode(bytes,type){
      if(bytes.subarray(0,8).equals(pngSignature))return bytes;
      if(!['image/jpeg','image/webp'].includes(type))throw Error('Use an actual PNG, JPEG or WebP image before exporting.');
      browser??=await launchStoryboardBrowser();
      page??=await browser.newPage();
      const encoded=await page.evaluate(async source=>{
        const image=new Image();
        image.src=source;
        await image.decode();
        const width=image.naturalWidth,height=image.naturalHeight;
        if(!width||!height||width*height>30000000)throw Error('Image dimensions exceed the PNG export limit.');
        const canvas=document.createElement('canvas');
        canvas.width=width;
        canvas.height=height;
        canvas.getContext('2d').drawImage(image,0,0);
        const data=canvas.toDataURL('image/png');
        if(!data.startsWith('data:image/png;base64,'))throw Error('The browser did not encode a PNG image.');
        return data.split(',')[1];
      },'data:'+type+';base64,'+bytes.toString('base64'));
      const png=Buffer.from(encoded,'base64');
      if(!png.subarray(0,8).equals(pngSignature))throw Error('Image conversion did not produce PNG bytes.');
      return png;
    },
    async close(){await browser?.close();},
  };
}

export function pngFilename(filename){
  return filename.replace(/\.[a-z0-9]+$/i,'')+'.png';
}

export const frames = [
 {id:'ink',name:'Classic Ink',tag:'THE ORIGINAL',bg:'#ffffff',fg:'#171717',accent:'#171717',decoration:'classic',caption:'GOOD TIMES. BADBOOTH.'},
 {id:'paper',name:'Paper Club',tag:'A LITTLE NOSTALGIA',bg:'#eee9dc',fg:'#34322c',accent:'#aaa28a',decoration:'paper',caption:'MEMBERS OF THE MOMENT'},
 {id:'dark',name:'After Dark',tag:'LATE NIGHT ENERGY',bg:'#252027',fg:'#faf7ef',accent:'#D6D0FF',decoration:'stars',caption:'MEET ME AFTER DARK'},
 {id:'lime',name:'Lime Rush',tag:'LOUD & CLEAR',bg:'#D9FF70',fg:'#171717',accent:'#171717',decoration:'bold',caption:'A LITTLE EXTRA. ALWAYS.'},
 {id:'violet',name:'Violet Mood',tag:'IN YOUR OWN WORLD',bg:'#D6D0FF',fg:'#302347',accent:'#695783',decoration:'orbit',caption:'SAME PLANET. DIFFERENT MOOD.'},
 {id:'ticket',name:'Film Ticket',tag:'ADMIT ONE MOMENT',bg:'#f3e1bd',fg:'#392c24',accent:'#775b40',decoration:'ticket',caption:'ADMIT ONE / KEEP FOREVER'},
 {id:'notes',name:'Soft Notes',tag:'LOVE, YOURSELF',bg:'#f4e8e4',fg:'#624843',accent:'#ae8277',decoration:'notes',caption:'a little note to remember'},
 {id:'midnight',name:'Midnight Studio',tag:'THE NIGHT EDIT',bg:'#17212d',fg:'#f0eee7',accent:'#9baec1',decoration:'grid',caption:'STUDIO 00:00 / OFF THE RECORD'},
];
export const filters = [
 {id:'original',name:'Original'}, {id:'bw',name:'Black & White'}, {id:'vintage',name:'Vintage'}, {id:'warm',name:'Warm'}, {id:'cool',name:'Cool'}, {id:'soft',name:'Soft'}, {id:'dreamy',name:'Dreamy'}, {id:'contrast',name:'High Contrast'}, {id:'fade',name:'Fade'}, {id:'film',name:'Film'},
];
export const geometry = {width:720,height:2400,x:160,y:132,w:400,h:462,gap:24};
export function cropRect(sw,sh,dw,dh) {const scale=Math.max(dw/sw,dh/sh);return {x:(sw-dw/scale)/2,y:(sh-dh/scale)/2,w:dw/scale,h:dh/scale};}
export function drawCover(ctx,source,x,y,w,h,mirror=false) {const r=cropRect(source.videoWidth||source.naturalWidth||source.width,source.videoHeight||source.naturalHeight||source.height,w,h);ctx.save();if(mirror){ctx.translate(x+w,y);ctx.scale(-1,1);x=0;y=0;}ctx.drawImage(source,r.x,r.y,r.w,r.h,x,y,w,h);ctx.restore();}
export function processPixels(data,id) {for(let i=0;i<data.length;i+=4){let r=data[i],g=data[i+1],b=data[i+2];const l=.299*r+.587*g+.114*b;if(id==='bw')r=g=b=l;else if(id==='vintage'){r=.393*r+.769*g+.189*b;g=.349*data[i]+.686*data[i+1]+.168*data[i+2];b=.272*data[i]+.534*data[i+1]+.131*data[i+2];r=r*.85+18;g=g*.85+12;b=b*.85+8;}else if(id==='warm'){r+=20;g+=5;b-=12;}else if(id==='cool'){r-=12;g+=4;b+=23;}else if(id==='soft'){r=r*.82+30;g=g*.82+30;b=b*.82+30;}else if(id==='dreamy'){r=r*.8+43;g=g*.8+28;b=b*.8+48;}else if(id==='contrast'){r=(r-128)*1.4+128;g=(g-128)*1.4+128;b=(b-128)*1.4+128;}else if(id==='fade'){r=r*.7+42;g=g*.7+42;b=b*.7+42;}else if(id==='film'){const grain=((i*13%29)-14)*.45;r=(r-128)*1.13+138+grain;g=(g-128)*1.07+131+grain;b=(b-128)*.95+120+grain;}data[i]=r;data[i+1]=g;data[i+2]=b;}return data;}
export function loadImage(src){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Could not read this photo. Please try capturing it again.'));img.src=src;});}
export async function renderStrip(canvas,frame,photos=[],filter='original') {
 const images=await Promise.all(photos.map(loadImage));canvas.width=geometry.width;canvas.height=geometry.height;const c=canvas.getContext('2d');if(!c)throw new Error('Your browser could not create the strip. Try another browser.');
 const {x,y,w,h,gap}=geometry;c.fillStyle=frame.bg;c.fillRect(0,0,720,2400);
 c.strokeStyle=frame.accent;c.fillStyle=frame.fg;
 if(frame.decoration==='grid'){c.globalAlpha=.13;for(let k=0;k<720;k+=40){c.beginPath();c.moveTo(k,0);c.lineTo(k,2400);c.stroke();}for(let k=0;k<2400;k+=40){c.beginPath();c.moveTo(0,k);c.lineTo(720,k);c.stroke();}c.globalAlpha=1;}
 if(frame.decoration==='paper'||frame.decoration==='notes'){c.globalAlpha=.15;for(let k=18;k<2400;k+=24){c.fillRect(20,k,680,1);}c.globalAlpha=1;}
 if(frame.decoration==='ticket'){c.setLineDash([8,9]);c.strokeRect(22,24,676,2352);c.setLineDash([]);for(let k=65;k<2350;k+=72){c.fillStyle='#F7F6F2';c.beginPath();c.arc(0,k,12,0,Math.PI*2);c.arc(720,k,12,0,Math.PI*2);c.fill();}}
 c.fillStyle=frame.fg;c.textAlign='left';c.font='bold 22px Arial';c.fillText(frame.tag,54,77);c.textAlign='right';c.fillText('VOL. 01',666,77);
 for(let i=0;i<4;i++){const top=y+i*(h+gap);if(images[i]){drawCover(c,images[i],x,top,w,h);if(filter!=='original'){const pixels=c.getImageData(x,top,w,h);processPixels(pixels.data,filter);c.putImageData(pixels,x,top);}}else{c.fillStyle=frame.id==='ink'?'#e8e6e0':frame.fg;c.globalAlpha=.12;c.fillRect(x,top,w,h);c.globalAlpha=1;c.strokeStyle=frame.accent;c.lineWidth=2;c.beginPath();c.ellipse(360,top+175,74,88,0,0,Math.PI*2);c.stroke();c.beginPath();c.arc(360,top+368,145,Math.PI,0);c.stroke();c.font='18px Arial';c.fillStyle=frame.fg;c.textAlign='left';c.fillText(`0${i+1}`,x+20,top+32);}}
 c.fillStyle=frame.fg;c.textAlign='center';c.font=frame.decoration==='notes'?'italic bold 75px Georgia':'bold 78px Arial';c.fillText('badbooth.',360,2222);c.font='18px Arial';c.fillText(frame.caption,360,2270);c.font='15px Arial';c.fillText('FOUR PHOTOS. ONE ICONIC STRIP.',360,2330);
 if(frame.decoration==='stars'){c.font='50px Georgia';c.fillText('✦',635,2195);c.fillText('✦',85,2325);}if(frame.decoration==='orbit'){c.beginPath();c.ellipse(360,2195,275,65,-.1,0,Math.PI*2);c.stroke();}if(frame.decoration==='bold'){c.lineWidth=9;c.strokeRect(26,2100,668,265);}return canvas;
}
export function canvasBlob(canvas){return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG export failed. Please try again.')),'image/png'));}

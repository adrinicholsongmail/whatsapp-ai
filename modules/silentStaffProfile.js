import { spawn } from "node:child_process";
import { profileTherapist } from "./silentProjection.js";

const maxBytes=4*1024*1024;
function isSupportedImage(b) {
  return (b.length>3 && b[0]===255 && b[1]===216 && b[2]===255)
    || (b.length>8 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
}
function ocr(bytes) {
  return new Promise((resolve)=>{
    const cli=spawn("tesseract",["stdin","stdout","-l","eng+ara","--psm","11"],{
      stdio:["pipe","pipe","ignore"],env:{PATH:process.env.PATH,OMP_THREAD_LIMIT:"1"},
      timeout:2800,killSignal:"SIGKILL"
    });
    let copy="", closed=false;
    const finish=value=>{if(!closed){closed=true;resolve(value);}};
    cli.on("error",()=>finish(""));
    cli.on("close",code=>finish(code===0?copy:""));
    cli.stdin.on("error",()=>{});
    cli.stdout.setEncoding("utf8");
    cli.stdout.on("data",line=>{
      copy+=line;
      if(copy.length>6000){cli.kill("SIGKILL");finish("");}
    });
    cli.stdin.end(bytes);
  });
}
export function makeStaffProfileReader({apiKey,readText=ocr,fetchImage=fetch}={}) {
  let busy=0;
  return async image=>{
    const fromCaption=profileTherapist(image?.caption,"caption");
    const id=String(image?.id??"");
    if(!apiKey || !/^[0-9]{5,30}$/.test(id) || busy>=2) return fromCaption;
    busy++;
    try {
      const res=await fetchImage("https://api.waiaconnect.com/v1/media/"+id,{
        headers:{Authorization:"Bearer "+apiKey,Accept:"image/jpeg,image/png"},
        redirect:"error",signal:AbortSignal.timeout(2200)
      });
      const mime=res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      if(!res.ok || !["image/jpeg","image/png","application/octet-stream"].includes(mime)
        || Number(res.headers.get("content-length")??"0")>maxBytes || !res.body){
        await res.body?.cancel(); return fromCaption;
      }
      const reader=res.body.getReader();
      try {
        const chunks=[];let size=0;
        while(true){
          const {done,value}=await reader.read();
          if(done)break;
          size+=value.byteLength;
          if(size>maxBytes){await reader.cancel();return fromCaption;}
          chunks.push(value);
        }
        const bytes=Buffer.concat(chunks,size);
        if(!isSupportedImage(bytes))return fromCaption;
        const fromImage=profileTherapist(await readText(bytes),"image");
        return fromCaption&&fromImage&&fromCaption!==fromImage?null:fromCaption??fromImage;
      } finally {reader.releaseLock();}
    } catch {return fromCaption;} finally {busy--;}
  };
}

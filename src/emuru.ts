// Emuru in the browser: what surrounds the network (tools/emuru-server/common.py,
// the same rules in the same order). Pictures are grey, 0 black to 255 white, row-major.
export type Grey={data:Uint8Array;width:number;height:number};
export type EmuruSmall={vae_to_t5_w:number[][];vae_to_t5_b:number[];sos:number[];pad:number[];threshold:number;layers:number;heads:number;d_kv:number};
export const LINE=64;

// ByT5 reads bytes: each is its value + 3, then the end mark.
export const textIds=(text:string)=>BigInt64Array.from([...Array.from(new TextEncoder().encode(text),b=>BigInt(b+3)),1n]);

// Steps of 8 px the model may draw: the style line's own width per character, half again.
export function stepBudget(styleWidth:number,styleText:string,text:string){
 const n=Array.from(text).length,each=styleWidth/Math.max(1,Array.from(styleText).length);
 return Math.max(8+4*n,8+Math.ceil(n*each*1.5/8));
}

// Latents (8 numbers a step) to the decoder's input width: z·Wᵀ + b.
export function toDecoder(z:Float32Array,small:EmuruSmall){
 const {vae_to_t5_w:w,vae_to_t5_b:b}=small,d=b.length,k=w[0].length,n=z.length/k,out=new Float32Array(n*d);
 for(let s=0;s<n;s++)for(let i=0;i<d;i++){let v=b[i];const row=w[i];for(let j=0;j<k;j++)v+=z[s*k+j]*row[j];out[s*d+i]=v;}
 return out;
}

// Where the drawing ends: the first ten steps in a row that are all padding, else -1.
export function endOf(latents:Float32Array,small:EmuruSmall,after=10){
 const pad=small.pad,k=pad.length,n=latents.length/k,norm=Math.hypot(...pad),w=Math.min(after,n);let run=0;
 for(let s=0;s<n;s++){
  let dot=0,own=0;for(let j=0;j<k;j++){const v=latents[s*k+j];dot+=v*pad[j];own+=v*v;}
  run=dot/(Math.sqrt(own)*norm+1e-8)>small.threshold?run+1:0;if(run>=w)return s-w+1;
 }
 return -1;
}

export function cropColumns(im:Grey,from:number,to:number):Grey{
 const x0=Math.max(0,from),x1=Math.min(im.width,to),width=Math.max(0,x1-x0),data=new Uint8Array(width*im.height);
 for(let y=0;y<im.height;y++)data.set(im.data.subarray(y*im.width+x0,y*im.width+x0+width),y*width);
 return {data,width,height:im.height};
}
const darkest=(im:Grey)=>{const out=new Uint8Array(im.width);for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){const v=255-im.data[y*im.width+x];if(v>out[x])out[x]=v;}return out;};
// Columns of ink, split where a gap is wider than `gap`.
function groupsOf(cols:number[],gap:number){
 const out:[number,number][]=[];for(const x of cols){const last=out[out.length-1];if(last&&x-last[1]<=gap)last[1]=x;else out.push([x,x]);}
 return out;
}

// The style line without the blank paper on its left and right: after a long
// blank stretch the model takes the line as finished and draws nothing.
export function inkedPart(im:Grey):[number,number]{
 const dark=darkest(im);let a=0,b=im.width-1;while(a<im.width&&dark[a]<=95)a++;while(b>=0&&dark[b]<=95)b--;
 if(b<a)return [0,im.width];const m=im.height>>2;return [Math.max(0,a-m),Math.min(im.width,b+1+m)];
}

// A pale mark left after the word: a separate blob at a third of the letters' darkness or less.
export function trimPale(im:Grey):Grey{
 const dark=darkest(im),peak=dark.reduce((a,b)=>Math.max(a,b),0);if(peak<64)return im;
 const groups=groupsOf([...dark.keys()].filter(x=>dark[x]>peak*.15),im.height/2);
 while(groups.length>1){const [a,b]=groups[groups.length-1];if(Math.max(...dark.subarray(a,b+1))>=peak*.33)break;groups.pop();}
 return cropColumns(im,0,groups[groups.length-1][1]+1+(im.height>>3));
}

// Small dark marks around the word: a sliver of the style line's last letter
// before it, a fragment well after it. Kept when the text itself starts or ends with punctuation.
export function dropStrays(im:Grey,text:string):Grey{
 const {width:w,height:h}=im,top=new Int32Array(w).fill(h),bottom=new Int32Array(w).fill(-1);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(im.data[y*w+x]<128){if(y<top[x])top[x]=y;if(y>bottom[x])bottom[x]=y;}
 let groups=groupsOf([...top.keys()].filter(x=>bottom[x]>=0),Math.floor(h/10));if(!groups.length)return im;
 const rows=(g:[number,number][])=>{let t=h,b=-1;for(const [a,z] of g)for(let x=a;x<=z;x++)if(bottom[x]>=0){t=Math.min(t,top[x]);b=Math.max(b,bottom[x]);}return b-t;};
 const small=(g:[number,number],rest:[number,number][],share:number)=>g[1]-g[0]<h>>2&&rows([g])<rows(rest)*share,word=(ch:string|undefined)=>!!ch&&/[\p{L}\p{N}]/u.test(ch),chars=Array.from(text);
 let left=Math.max(0,groups[0][0]-(h>>4)),right=w;
 if(word(chars[0])&&groups.length>1&&groups[0][0]<h>>3&&small(groups[0],groups.slice(1),.5)){left=Math.max(0,groups[1][0]-(h>>4));groups=groups.slice(1);}
 const n=groups.length;
 if(word(chars[chars.length-1])&&n>1&&groups[n-1][0]-groups[n-2][1]>h/2&&small(groups[n-1],groups.slice(0,-1),.75))right=Math.min(w,groups[n-2][1]+1+(h>>3));
 return left||right!==w?cropColumns(im,left,right):im;
}

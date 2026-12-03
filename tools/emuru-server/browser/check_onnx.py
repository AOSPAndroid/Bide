"""Emuru with ONNX Runtime only (the loop the browser would run, in numpy)."""
import sys,json,time,numpy as np,onnxruntime as ort
from PIL import Image,ImageDraw,ImageFont
D=sys.argv[1];OUT=sys.argv[2];sm=json.load(open(f'{D}/small.json'))
W=np.array(sm['vae_to_t5_w'],np.float32);B=np.array(sm['vae_to_t5_b'],np.float32);SOS=np.array(sm['sos'],np.float32);PAD=np.array(sm['pad'],np.float32);TH=sm['threshold'];L,H,DK=sm['layers'],sm['heads'],sm['d_kv']
o=ort.SessionOptions();o.intra_op_num_threads=4
t=time.time();S={n:ort.InferenceSession(f'{D}/{n}.onnx',o,providers=['CPUExecutionProvider']) for n in ['vae_encoder','text_encoder','cross_kv','decoder_step','vae_decoder']};print('load',round(time.time()-t,1),'s',flush=True)
def to_t5(z):return z@W.T+B
def stops(canvas):
    c=canvas[0];sim=(c@PAD)/(np.linalg.norm(c,axis=1)*np.linalg.norm(PAD)+1e-8);w=min(10,len(sim));hit=sim>TH
    for i in range(len(sim)-w+1):
        if hit[i:i+w].sum()>w-1:return i
    return -1
def redraw(style_img,style_text,text):
    a=np.asarray(style_img.convert('RGB').resize((style_img.width*64//style_img.height,64)),np.float32)/127.5-1
    x=a.transpose(2,0,1)[None].copy()
    ids=np.array([[b+3 for b in (style_text+' '+text).encode()]+[1]],np.int64)  # ByT5: bytes+3, then </s>
    hid=S['text_encoder'].run(None,{'input_ids':ids})[0]
    cross=S['cross_kv'].run(None,{'hidden':hid})
    style=S['vae_encoder'].run(None,{'image':x})[0]
    emb=np.concatenate([SOS[None,None],to_t5(style)],1).astype(np.float32)
    selfkv=[np.zeros((1,H,0,DK),np.float32) for _ in range(2*L)]
    canvas=style;stop=-1
    for _ in range(8+4*len(text)):
        feeds={'embeds':emb,'hidden':hid,**{f'self_{j}_{i}':selfkv[2*i+(j=='v')] for i in range(L) for j in 'kv'},**{f'cross_{j}_{i}':cross[2*i+(j=='v')] for i in range(L) for j in 'kv'}}
        out=S['decoder_step'].run(None,feeds);lat=out[0];selfkv=out[1:]
        canvas=np.concatenate([canvas,lat],1);stop=stops(canvas)
        if stop>=0:break
        emb=to_t5(lat).astype(np.float32)
    img=S['vae_decoder'].run(None,{'latents':canvas.astype(np.float32)})[0]
    end=stop*8 if stop>=0 else img.shape[-1]
    g=((img[0,0,:,x.shape[-1]:end]+1)*127.5).clip(0,255).astype(np.uint8)
    return Image.fromarray(g)
FONTS={'dejavu-serif':'/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf','lib-sans(arial)':'/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf','lib-serif(times)':'/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf','pt-serif(georgia)':'/home/user/Bide/src/browser/fonts/extra/PT_Serif-Web-Regular.ttf','lib-mono(courier)':'/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf','dejavu-sans(verdana)':'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'}
STYLE='Total TTC 1 280,40 au 12/03/2026 - Garnier';WORDS=['1 450','août','Lundi 14','Garnier','2027']
def line(t,f):
    im=Image.new('RGB',(int(f.getlength(t))+16,64),'white');ImageDraw.Draw(im).text((8,8),t,font=f,fill='black');return im
rows=[];times=[]
for name,p in FONTS.items():
    f=ImageFont.truetype(p,40);st=line(STYLE,f)
    for w in WORDS:
        t=time.time();r=redraw(st,STYLE,w);times.append(time.time()-t)
        gen=r.convert('RGB') if r.width>1 else Image.new('RGB',(8,64),'red');truth=line(w,f)
        row=Image.new('RGB',(gen.width+truth.width+20,64),'#ddd');row.paste(gen,(0,0));row.paste(truth,(gen.width+20,0));rows.append(row)
g=Image.new('RGB',(max(r.width for r in rows),len(rows)*68),'#888');[g.paste(r,(0,k*68)) for k,r in enumerate(rows)];g.save(OUT)
print('average',round(sum(times)/len(times),2),'s per word')

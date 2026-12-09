#!/usr/bin/env python3
"""Desktop validation adapter for the SAME TypeScript photo engine, not shipped in the app.
JSON lines on stdin/stdout. Uses CPU ONNX and Pillow/OpenCV image operations.
"""
import json, sys, tempfile, pathlib, uuid
import numpy as np
import cv2
from PIL import Image, ImageOps
import onnxruntime as ort
ROOT=pathlib.Path(tempfile.mkdtemp(prefix='cardcorpus-engine-'))
sessions={}
def file(path): return path.removeprefix('file://')
def save(values):
    p=ROOT/(str(uuid.uuid4())+'.f32'); np.asarray(values,dtype='<f4').tofile(p); return str(p)
def image(path):return np.array(ImageOps.exif_transpose(Image.open(file(path))).convert('RGB'))
def dispatch(command,args):
    if command=='runTensor':
        model,tensor,shape,name=args
        if model not in sessions:
            opts=ort.SessionOptions();opts.intra_op_num_threads=2;opts.inter_op_num_threads=1
            sessions[model]=ort.InferenceSession(file(model),opts,providers=['CPUExecutionProvider'])
        session=sessions[model];values=session.run(None,{name:np.fromfile(file(tensor),'<f4').reshape(shape)})
        return [{'name':out.name,'shape':list(v.shape),'uri':save(v)} for out,v in zip(session.get_outputs(),values)]
    if command=='searchIndex':
        path,feature,mask,top=args;f=np.array(feature,np.float32);x=np.memmap(file(path),mode='r',dtype='<f4').reshape(-1,len(f));m=np.fromfile(file(mask),'u1');best=[]
        for start in range(0,len(x),1024):
            v=x[start:start+1024]@f;v[m[start:start+len(v)]==0]=-2
            indices=np.argsort(-v,kind='stable')[:top]
            best.extend((float(v[i]),int(start+i)) for i in indices if v[i]>-2)
            best=sorted(best,key=lambda item:(-item[0],item[1]))[:top]
        return [{'index':i,'similarity':s}for s,i in best]
    if command=='warpImage':
        path,corners,w,h=args;im=image(path);matrix=cv2.getPerspectiveTransform(np.array(corners,np.float32),np.array([[0,0],[w,0],[w,h],[0,h]],np.float32));crop=cv2.warpPerspective(im,matrix,(w,h),flags=cv2.INTER_LINEAR);target=ROOT/(str(uuid.uuid4())+'.png');Image.fromarray(crop).save(target);return{'uri':str(target),'width':w,'height':h}
    if command=='prepareImageTensor':
        path,o=args;im=image(path);sh,sw=im.shape[:2]
        if o.get('detector'):
            gain=1280/max(sw,sh);nw,nh=round(sw*gain),round(sh*gain);cw,ch=(960,1280) if nw<=960 else ((1280,960) if nh<=960 else (1280,1280));canvas=np.full((ch,cw,3),114,np.uint8);canvas[:nh,:nw]=cv2.resize(im,(nw,nh),interpolation=cv2.INTER_LINEAR);values=canvas.astype(np.float32).transpose(2,0,1)[None]/255
            return{'uri':save(values),'shape':list(values.shape),'width':sw,'height':sh,'gainX':nw/sw,'gainY':nh/sh}
        w,h=o['width'],o['height'];gray=o.get('gray',False);regions=o.get('regions',[[0,0,1,1]]);parts=[]
        for left,top,rw,rh in regions:
            left*=sw;top*=sh;rw*=sw;rh*=sh
            if o.get('centerCrop'):
                side=min(rw,rh);left+=(rw-side)/2;top+=(rh-side)/2;rw=rh=side
            crop=im[max(0,int(top)):min(sh,int(top+rh)),max(0,int(left)):min(sw,int(left+rw))]
            width=min(w,max(16,round(h*rw/rh))) if o.get('preserveAspect') else w
            resized=cv2.resize(crop,(width,h),interpolation=cv2.INTER_LINEAR)
            if gray:resized=cv2.cvtColor(resized,cv2.COLOR_RGB2GRAY)[:,:,None]
            canvas=np.full((h,w,1 if gray else 3),128,np.uint8);canvas[:,:width]=resized
            part=canvas.astype(np.float32).transpose(2,0,1)/255;mean=np.array(o.get('mean',[0]*len(part)))[:,None,None];std=np.array(o.get('std',[1]*len(part)))[:,None,None];parts.append((part-mean)/std)
        values=np.stack(parts).astype(np.float32)
        return{'uri':save(values),'shape':list(values.shape),'width':sw,'height':sh}
    raise ValueError(command)
for line in sys.stdin:
    try:
        request=json.loads(line); result=dispatch(request['command'],request['args']);print(json.dumps({'id':request['id'],'result':result}),flush=True)
    except Exception as e:
        import traceback;traceback.print_exc(file=sys.stderr);print(json.dumps({'id':request.get('id'),'error':str(e)}),flush=True)

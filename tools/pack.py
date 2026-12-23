# Turns an ONNX model with one fixed input size into a short list of graphics steps plus its weights. The steps are run by src/engine.ts.
#   picture-like data ("C") is kept as blocks of four channels in half precision; everything else ("P") is plain rows in full precision
#   python tools/pack.py things things_full.onnx public/models/things.bin 640
import sys, json, struct, collections, tempfile, os, numpy as np, onnx, onnxruntime as ort
from onnx import helper, numpy_helper as nh

def ready(path, size):
    '''fixes the input size, works out everything that does not depend on the picture, and notes the shape of every result'''
    m=onnx.load(path); i=m.graph.input[0]; full=[1,3,size,size]
    for d,v in zip(i.type.tensor_type.shape.dim,full): d.ClearField('dim_param'); d.dim_value=v
    f=os.path.join(tempfile.mkdtemp(),'ready.onnx'); o=ort.SessionOptions(); o.log_severity_level=3; o.graph_optimization_level=ort.GraphOptimizationLevel.ORT_ENABLE_BASIC; o.optimized_model_filepath=f; cpu=['CPUExecutionProvider']
    ort.InferenceSession(m.SerializeToString(),o,providers=cpu); m=onnx.load(f); all_=onnx.load(f); have={q.name for q in m.graph.output}
    for t in [t for n in m.graph.node for t in n.output if t and t not in have]: all_.graph.output.append(helper.make_empty_tensor_value_info(t))
    o=ort.SessionOptions(); o.log_severity_level=3; o.graph_optimization_level=ort.GraphOptimizationLevel.ORT_DISABLE_ALL; s=ort.InferenceSession(all_.SerializeToString(),o,providers=cpu); r=dict(zip([q.name for q in s.get_outputs()],s.run(None,{i.name:np.random.rand(*full).astype(np.float32)}))); r[i.name]=np.zeros(full,np.float32); return m,r

name,src_,out,size_=sys.argv[1:5]; m,R=ready(src_,int(size_)); g=m.graph; K={i.name:nh.to_array(i) for i in g.initializer}; S={k:list(v.shape) for k,v in R.items()}; S.update({k:list(v.shape) for k,v in K.items()})
use={}; 
for n in g.node:
    for t in n.input: use.setdefault(t,[]).append(n)
outs=[o.name for o in g.output]; at=lambda n:{a.name:helper.get_attribute_value(a) for a in n.attribute}
T=[]; ops=[]; blob=bytearray(); where={}; done=set(); prod=lambda s:int(np.prod(s)) if len(s) else 1
def tensor(size,kind): T.append([int(size),kind]); return len(T)-1               # size counted in numbers
def const(a,half):
    while len(blob)%16: blob.append(0)
    b=a.astype(np.float16 if half else np.float32).tobytes(); o=len(blob); blob.extend(b); T.append([a.size,'h' if half else 'f',o,len(b)]); return len(T)-1
def emit(o,i,y,**p): ops.append(dict(o=o,i=i,y=y,**p)); return y
C,P={},{}                       # name -> tensor id, in each layout
c4=lambda s:-(-s[1]//4)*4*s[2]*s[3]
def newC(t): C[t]=tensor(c4(S[t]),'c'); return C[t]
def newP(t): P[t]=tensor(prod(S[t]),'p'); return P[t]
def asC(t):
    if t not in C: src=P[t]; s=S[t]; emit('toC',[src],newC(t),c=s[1],h=s[2],w=s[3])
    return C[t]
def asP(t):
    if t in K:
        if t not in P: P[t]=const(K[t].reshape(-1) if K[t].size else K[t],False)
        return P[t]
    if t not in P: src=C[t]; s=S[t]; emit('toP',[src],newP(t),c=s[1],h=s[2],w=s[3])
    return P[t]
def strides(s): r=[1]*len(s); [r.__setitem__(i,r[i+1]*s[i+1]) for i in range(len(s)-2,-1,-1)]; return r
def fold(d,*st):                # joins neighbouring dimensions that are walked in one go
    D=[];Q=[[] for _ in st]
    for i,n in enumerate(d):
        if n==1: continue
        if D and all(q[-1]==s[i]*n for q,s in zip(Q,st)): D[-1]*=n; [q.__setitem__(-1,s[i]) for q,s in zip(Q,st)]
        else: D.append(n); [q.append(s[i]) for q,s in zip(Q,st)]
    while len(D)<4: D.insert(0,1); [q.insert(0,0) for q in Q]
    assert len(D)==4,(d,st); return D,Q
def copy(src,y,d,si,so,oi=0,oo=0): D,(a,b)=fold(d,si,so); emit('copy',[src],y,d=D,a=a,b=b,oa=int(oi),ob=int(oo))
def broad(s,o): p=[1]*(len(o)-len(s))+list(s); st=strides(p); return [0 if n==1 else k for n,k in zip(p,st)]
only=lambda t:use[t][0] if t not in outs and len(use.get(t,[]))==1 else None
def scal(t): return float(K[t].reshape(-1)[0]) if t in K and K[t].size==1 else None
def after(t):                   # what directly follows a convolution and can be done in the same step
    act='none'; a,b=1.0,0.0; u=use.get(t,[])
    if t in outs: return t,act,a,b
    if len(u)==2:
        s=[n for n in u if n.op_type in('Sigmoid','HardSigmoid')]; q=[n for n in u if n.op_type=='Mul']
        if s and q and set(q[0].input)=={t,s[0].output[0]} and only(s[0].output[0]): done.add(id(s[0])); done.add(id(q[0])); act={'Sigmoid':'silu','HardSigmoid':'hswish'}[s[0].op_type]; t=q[0].output[0]
    elif len(u)==1 and u[0].op_type=='Relu': done.add(id(u[0])); act='relu'; t=u[0].output[0]
    n=only(t)
    if n is not None and n.op_type=='Mul' and any(scal(q) is not None for q in n.input): a=next(scal(q) for q in n.input if scal(q) is not None); done.add(id(n)); t=n.output[0]; n=only(t)
    if n is not None and n.op_type=='Add' and any(scal(q) is not None for q in n.input): b=next(scal(q) for q in n.input if scal(q) is not None); done.add(id(n)); t=n.output[0]
    return t,act,a,b
inp=g.input[0].name; C[inp]=tensor(c4(S[inp]),'c'); padded={}; rows={}; lnat={}
def inp_C(t):                   # looks through a pad of one row and column, which reads as zero anyway
    return (asC(padded[t]),padded[t],1) if t in padded else (asC(t),t,0)
for n in g.node:
    if id(n) in done: continue
    o,A,i,y=n.op_type,at(n),list(n.input),n.output[0]; s=S[i[0]] if i else None
    if o in('Sub','Div') and name=='scene' and i[1] in K and K[i[1]].shape==(1,3,1,1): C[y]=C[i[0]]; continue          # the usual colour shift, done while the picture is loaded
    if o=='Conv':
        x,src,_=inp_C(i[0]); w=K[i[1]]; G=A.get('group',1); O,I,kh,kw=w.shape; t,act,a,b=after(y); o4=-(-O//4); bias=np.zeros(o4*4,np.float32)
        if len(i)>2: bias[:O]=K[i[2]]
        if G==O and I==1 and G>1: q=np.zeros((o4*4,kh,kw),np.float32); q[:O]=w[:,0]; W=q.reshape(o4,4,kh,kw).transpose(0,2,3,1); kind='dw'
        else: assert G==1 or (I%4==0 and O//G%4==0); i4=-(-I//4); q=np.zeros((o4*4,i4*4,kh,kw),np.float32); q[:O,:I]=w; W=q.reshape(o4,4,i4,4,kh,kw).transpose(0,2,4,5,3,1); kind='conv'
        assert np.abs(w).max()<65000 and np.abs(bias).max()<65000; z=S[src]; e=S[y]; S[t]=S[y]
        emit(kind,[x,const(W.reshape(-1),True),const(bias,True)],newC(t),k=kh,s=A['strides'][0],p=A['pads'][0],act=act,a=a,b=b,ic=-(-I//4),ih=z[2],iw=z[3],oc=o4,oh=e[2],ow=e[3],g=O//G//4 if G>1 and kind=='conv' else 0)
    elif o=='Pad' and i[0] in C: assert K[i[1]].tolist()==[0,0,0,0,0,0,1,1]; padded[y]=i[0]
    elif o=='Pad': a=K[i[1]].tolist(); d=len(s); v=np.full(1,K[i[2]] if len(i)>2 and i[2] else 0,np.float32); assert sum(a)==1; ax=a.index(1)-d; src=asP(i[0]); t=newP(y); st=strides(S[y]); copy(src,t,s,strides(s),st); e=list(s); e[ax]=1; copy(const(v,False),t,e,[0]*d,st,0,s[ax]*st[ax])
    elif o=='MaxPool': x,src,_=inp_C(i[0]); z=S[src]; emit('pool',[x],newC(y),ih=z[2],iw=z[3],oc=z[1]//4,oh=S[y][2],ow=S[y][3])
    elif o=='Resize': z=S[i[0]]; emit('up' if A['mode']==b'nearest' else 'cubic',[asC(i[0])],newC(y),ih=z[2],iw=z[3],oc=-(-z[1]//4),oh=S[y][2],ow=S[y][3])
    elif o=='Softmax' and len(s)==4 and A['axis']==1: emit('softC',[asC(i[0])],newC(y),c=s[1],h=s[2],w=s[3])
    elif o=='Concat' and A['axis']==1 and all(t in C for t in i):
        assert all(S[t][1]%4==0 for t in i); t=newC(y); k=0
        for q in i: n_=c4(S[q]); emit('move',[C[q]],t,n=n_,f=0,t=k); k+=n_
    elif o=='Split' and i[0] in C and A['axis']==1:
        k=0
        for q in n.output: n_=c4(S[q]); emit('move',[C[i[0]]],newC(q),n=n_,f=k,t=0); k+=n_
    elif o in('Add','Mul') and all(t in C for t in i) and S[i[0]]==S[i[1]]: emit('binC',[C[i[0]],C[i[1]]],newC(y),f=o,n=c4(S[y])//4)
    elif o in('Reshape','Unsqueeze','Squeeze'): 
        if i[0] in rows: rows[y]=rows[i[0]]
        else: P[y]=asP(i[0])
    elif o=='Tile': rows[y]=rows[i[0]]
    elif o=='Transpose': a=list(A['perm']); st=strides(s); copy(asP(i[0]),newP(y),S[y],[st[k] for k in a],strides(S[y]))
    elif o=='Slice':
        st=strides(s); off=0
        for b,ax,step in zip(K[i[1]].tolist(),K[i[3]].tolist(),K[i[4]].tolist() if len(i)>4 else [1]*9): assert step==1; off+=(b if b>=0 else b+s[ax])*st[ax]
        copy(asP(i[0]),newP(y),S[y],st,strides(S[y]),off)
    elif o=='Gather': k=int(K[i[1]]); ax=A.get('axis',0); st=strides(s); k=k if k>=0 else k+s[ax]; q=st[:ax]+st[ax+1:]; copy(asP(i[0]),newP(y),S[y],q,strides(S[y]),k*st[ax])
    elif o=='Split':
        ax=A['axis']; st=strides(s); k=0
        for q in n.output: copy(asP(i[0]),newP(q),S[q],st,strides(S[q]),k*st[ax]); k+=S[q][ax]
    elif o=='Concat':
        ax=A['axis']; t=[asP(q) for q in i]; r=newP(y); st=strides(S[y]); k=0
        for q,z in zip(i,t): copy(z,r,S[q],strides(S[q]),st,0,k*st[ax]); k+=S[q][ax]
    elif o=='Gemm' or (o=='MatMul' and i[1] in K):
        w=K[i[1]]; w=w.reshape(w.shape[0],-1); kk,M=w.shape; k4,m4=-(-kk//4),-(-M//4); q=np.zeros((k4*4,m4*4),np.float32); q[:kk,:M]=w; W=q.reshape(k4,4,m4,4).transpose(2,0,1,3); bias=np.zeros(m4*4,np.float32)
        if len(i)>2: bias[:M]=K[i[2]]
        x=asP(i[0]); t,act,a,b=after(y) if False else (y,'none',1,0); emit('gemm' if kk%4==0 else 'gemm1',[x,const(W.reshape(-1),True),const(bias,False)],newP(t),n=prod(s)//kk,k=kk,m=M,act=act)
    elif o=='MatMul': z=S[i[1]]; assert z[-1]%4==0; emit('mat',[asP(i[0]),asP(i[1])],newP(y),b=prod(s[:-2]),n=s[-2],k=s[-1],m=z[-1])
    elif o=='Softmax': assert A['axis'] in(-1,len(s)-1); emit('soft',[asP(i[0])],newP(y),n=s[-1],r=prod(s[:-1]))
    elif o=='ReduceMean' and [q.op_type for q in use[y]]==['Sub'] and use[y][0].input[0]==i[0]:    # layer norm, written out as nine steps
        c=[n]; e=use[y][0]; c.append(e); d=e.output[0]
        pw=next(q for q in use[d] if q.op_type=='Pow'); dv=next(q for q in use[d] if q.op_type=='Div'); rm=only(pw.output[0]); ad=only(rm.output[0]); sq=only(ad.output[0]); assert only(sq.output[0]) is dv; eps=next(scal(q) for q in ad.input if scal(q) is not None); mu=only(dv.output[0]); pl=only(mu.output[0]); assert mu.op_type=='Mul' and pl.op_type=='Add'
        W=K[next(q for q in mu.input if q in K)]; B=K[next(q for q in pl.input if q in K)]; [done.add(id(q)) for q in(e,pw,dv,rm,ad,sq,mu,pl)]; lnat[id(pl)]=1; emit('norm',[asP(i[0]),const(np.concatenate([W.reshape(-1),B.reshape(-1)]),False)],newP(pl.output[0]),n=s[-1],r=prod(s[:-1]),eps=eps)
    elif o in('ReduceMean','ReduceSum','ReduceMax'): emit('red',[asP(i[0])],newP(y),f=o[6:],n=s[-1],r=prod(s[:-1]))
    elif o=='TopK' and s[-1]>1000: idx=n.output[1]; rows[idx]=tensor(int(K[i[1]][0]),'i'); emit('rank',[asP(i[0])],rows[idx],n=s[-1],k=int(K[i[1]][0])); assert y not in use
    elif o=='TopK': assert n.output[1] not in use; emit('top',[asP(i[0])],newP(y),n=s[-1],r=prod(s[:-1]),k=int(K[i[1]][0]))
    elif o=='GatherElements': emit('rows',[asP(i[0]),rows[i[1]]],newP(y),n=s[-1],r=S[y][1])
    elif o=='GridSample': z=S[i[1]]; emit('grid',[asP(i[0]),asP(i[1])],newP(y),b=s[0],c=s[1],h=s[2],w=s[3],q=z[1],p=z[2])
    elif o in('Relu','Sigmoid','Erf','Log','Sqrt','Clip'): lo,hi=(scal(i[1]) if len(i)>1 and i[1] else -3e38,scal(i[2]) if len(i)>2 and i[2] else 3e38) if o=='Clip' else (0,0); emit('una',[asP(i[0])],newP(y),f=o,n=prod(s),lo=lo,hi=hi)
    elif o in('Add','Sub','Mul','Div'): a,b=broad(S[i[0]],S[y]),broad(S[i[1]],S[y]); D,(a,b)=fold(S[y],a,b) ; x=asP(i[0]); z=asP(i[1]); emit('bin',[x,z],newP(y),f=o,d=D,a=a,b=b)
    else: raise SystemExit(f'no step for {o} {n.name} {[S[t] for t in i if t]}')
res=[[q,asP(q),S[q]] for q in outs]
while len(blob)%16: blob.append(0)
plan=json.dumps(dict(v=1,size=S[inp][2],input=C[inp],t=T,ops=ops,out=res),separators=(',',':')).encode(); head=struct.pack('<4sI',b'OUT1',len(plan)); pad=(-(8+len(plan)))%16
open(out,'wb').write(head+plan+b' '*pad+bytes(blob))
print(name,len(ops),'steps',dict(collections.Counter(q['o'] for q in ops)),'| plan',len(plan)//1000,'KB, all',round((8+len(plan)+len(blob))/1e6,1),'MB')

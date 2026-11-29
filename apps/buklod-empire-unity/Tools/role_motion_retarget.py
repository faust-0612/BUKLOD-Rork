"""Retarget helper recovered from the owner-verified original motion stage.\nOnly original licensed source motion channels; no fallback poses.\n"""
import bisect, hashlib, json, math, struct
BONE_MAP={'Body':'hips','Hips':'hips','Abdomen':'spine','Torso':'chest','Head':'head','UpperArm.L':'upperarm.l','LowerArm.L':'lowerarm.l','Fist.L':'hand.l','UpperArm.R':'upperarm.r','LowerArm.R':'lowerarm.r','Fist.R':'hand.r','UpperLeg.L':'upperleg.l','LowerLeg.L':'lowerleg.l','Foot.L':'foot.l','UpperLeg.R':'upperleg.r','LowerLeg.R':'lowerleg.r','Foot.R':'foot.r'}
Q0=(0.,0.,0.,1.);V0=(0.,0.,0.)
def sha(b): return hashlib.sha256(b).hexdigest()
def check(x,msg):
 if not x: raise ValueError(msg)
def add(a,b):return tuple(x+y for x,y in zip(a,b))
def sub(a,b):return tuple(x-y for x,y in zip(a,b))
def mul(a,k):return tuple(x*k for x in a)
def dot(a,b):return sum(x*y for x,y in zip(a,b))
def cross(a,b):return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
def norm(a):return math.sqrt(dot(a,a))
def unit(a):
 n=norm(a);check(math.isfinite(n) and n>1e-9,'Degenerate vector/quaternion');return mul(a,1/n)
def qi(q):return (-q[0],-q[1],-q[2],q[3])
def qm(a,b):
 v=add(add(mul(a[:3],b[3]),mul(b[:3],a[3])),cross(a[:3],b[:3]));return (*v,a[3]*b[3]-dot(a[:3],b[:3]))
def rot(q,v):return qm(qm(q,(*v,0)),qi(q))[:3]
def lerp(a,b,t):return add(mul(a,1-t),mul(b,t))
def slerp(a,b,t):
 a=unit(a);b=unit(b);c=dot(a,b)
 if c<0:b=mul(b,-1);c=-c
 if c>.9995:return unit(lerp(a,b,t))
 th=math.acos(max(-1,min(1,c)));return unit(add(mul(a,math.sin((1-t)*th)/math.sin(th)),mul(b,math.sin(t*th)/math.sin(th))))
def between(a,b):
 a,b=unit(a),unit(b);c=dot(a,b)
 if c<-.999999:
  axis=unit(cross(a,(1,0,0) if abs(a[0])<.8 else (0,1,0)));return (*axis,0.)
 return unit((*cross(a,b),1+c))
def read_glb(raw):
 check(len(raw)>=28 and struct.unpack_from('<4sII',raw)==(b'glTF',2,len(raw)),'Invalid GLB header');off=12;parts={}
 while off<len(raw):
  n,t=struct.unpack_from('<I4s',raw,off);off+=8;check(n%4==0 and off+n<=len(raw) and t not in parts,'Invalid GLB chunks');parts[t]=raw[off:off+n];off+=n
 check(set(parts)=={b'JSON',b'BIN\0'},'Unsupported GLB chunks');d=json.loads(parts[b'JSON']);b=parts[b'BIN\0'];check(len(d['buffers'])==1 and 'uri' not in d['buffers'][0] and d['buffers'][0]['byteLength']<=len(b),'External/invalid buffer');return d,b

def encode(d,b):
 d['buffers'][0]['byteLength']=len(b);j=json.dumps(d,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode();j+=b' '*(-len(j)%4);b+=b'\0'*(-len(b)%4);return struct.pack('<4sII',b'glTF',2,28+len(j)+len(b))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(b),b'BIN\0')+b

def accessor(d,b,i):
 a=d['accessors'][i];check(a['componentType']==5126 and 'sparse' not in a and a['type'] in ('SCALAR','VEC3','VEC4'),'Unsupported animation accessor');n={'SCALAR':1,'VEC3':3,'VEC4':4}[a['type']];v=d['bufferViews'][a['bufferView']];start=v.get('byteOffset',0)+a.get('byteOffset',0);stride=v.get('byteStride',4*n);count=a['count'];check(0<count<=20000 and stride>=4*n and start+(count-1)*stride+4*n<=len(b) and start+(count-1)*stride+4*n<=v.get('byteOffset',0)+v['byteLength'],'Invalid animation buffer range');res=[struct.unpack_from('<'+'f'*n,b,start+k*stride) for k in range(count)];check(all(math.isfinite(x) for r in res for x in r),'Nonfinite animation');return res
class Rig:
 def __init__(self,d):
  self.nodes=d['nodes'];self.parents={};self.joints=set(i for s in d['skins'] for i in s['joints']);self.names={}
  for i,n in enumerate(self.nodes):
   for c in n.get('children',[]):check(c not in self.parents,'Multiple parents');self.parents[c]=i
   if i in self.joints:
    name=n.get('name');check(name and name not in self.names,'Ambiguous joint name');self.names[name]=i
  # Rigid accessory transforms do not participate in skeletal retargeting.
  active=set(self.joints)
  for i in list(self.joints):
   seen={i}
   while i in self.parents:
    i=self.parents[i];check(i not in seen,'Cyclic rig ancestry');seen.add(i);active.add(i)
  self.order=[]
  def visit(i,stack):
   check(i not in stack,'Cyclic rig');self.order.append(i)
   for c in self.nodes[i].get('children',[]):
    if c in active:visit(c,stack|{i})
  for i in sorted(active):
   if i not in self.parents:visit(i,set())
  check(len(self.order)==len(active),'Unreachable rig');self.rest={}
  for i in self.order:
   n=self.nodes[i]
   if 'matrix' in n:raise ValueError('Matrix node needs explicit decomposition')
   s=tuple(n.get('scale',(1,1,1)));check(min(s)>0 and max(s)-min(s)<.001*max(s),'Nonuniform/negative source scale');self.rest[i]=(tuple(n.get('translation',V0)),unit(tuple(n.get('rotation',Q0))),sum(s)/3)
  self.world=self.world_pose(self.rest)
 def world_pose(self,local):
  out={}
  for i in self.order:
   p,q,s=out.get(self.parents.get(i),(V0,Q0,1.));t,r,k=local[i];out[i]=(add(p,rot(q,mul(t,s))),unit(qm(q,r)),s*k)
  return out
 def joint(self,n):check(n in self.names,'Missing exact joint '+n);return self.names[n]

def original_clip(d,name):
 found=[a for a in d.get('animations',[]) if a.get('name','')==name];check(len(found)==1,'Ambiguous/missing source clip: '+name);return found[0]
def resolve(d,name):
 found=[a['name'] for a in d['animations'] if a['name'].split('|')[-1]==name];check(len(found)==1,'Ambiguous/missing native clip: '+name);return found[0]
def tracks(d,b,a):
 out={};end=0
 for c in a['channels']:
  t=c['target'];p=t['path'];check(p in ('translation','rotation','scale'),'Unsupported donor animation target');s=a['samplers'][c['sampler']];mode=s.get('interpolation','LINEAR');check(mode in ('LINEAR','STEP'),'Unsupported interpolation');xs=[r[0] for r in accessor(d,b,s['input'])];ys=accessor(d,b,s['output']);check(len(xs)==len(ys) and xs[0]>=0 and all(y>x for x,y in zip(xs,xs[1:])),'Invalid sampler');key=(t['node'],p);check(key not in out,'Duplicate channel');out[key]=(xs,ys,mode);end=max(end,xs[-1])
 check(.08<=end<=30,'Invalid motion duration');return out,end

def sample(track,t,rotation=False):
 xs,ys,mode=track;i=bisect.bisect_right(xs,t)-1
 if i<0:return ys[0]
 if i>=len(xs)-1 or mode=='STEP':return ys[i]
 f=(t-xs[i])/(xs[i+1]-xs[i]);return slerp(ys[i],ys[i+1],f) if rotation else lerp(ys[i],ys[i+1],f)
def basis(r,left,right,hips,head):
 w=r.world; x=unit(sub(w[r.joint(left)][0],w[r.joint(right)][0]));up=unit(sub(w[r.joint(head)][0],w[r.joint(hips)][0]));z=unit(cross(x,up));y=unit(cross(z,x));return x,y,z
def change_vector(v,a,b):return add(add(mul(b[0],dot(v,a[0])),mul(b[1],dot(v,a[1]))),mul(b[2],dot(v,a[2])))
def change_q(q,a,b):return unit((*change_vector(q[:3],a,b),q[3]))
def append_accessor(d,buf,rows,kind):
 n=len(rows[0]);start=len(buf);buf.extend(b'\0'*(-start%4));start=len(buf);raw=b''.join(struct.pack('<'+'f'*n,*x) for x in rows);buf.extend(raw);v=len(d['bufferViews']);d['bufferViews'].append({'buffer':0,'byteOffset':start,'byteLength':len(raw)});i=len(d['accessors']);a={'bufferView':v,'componentType':5126,'count':len(rows),'type':kind};
 if kind=='SCALAR':a.update(min=[min(x[0] for x in rows)],max=[max(x[0] for x in rows)])
 d['accessors'].append(a);return i

def retarget(d,buf,sd,sb,slot,source):
 tr,sr=Rig(d),Rig(sd);mapping={tr.joint(k):sr.joint(v) for k,v in BONE_MAP.items()};st=sr.world;tt=tr.world;src_basis=basis(sr,'upperarm.l','upperarm.r','hips','head');tar_basis=basis(tr,'UpperArm.L','UpperArm.R','Body','Head');ratio=norm(sub(tt[tr.joint('Head')][0],tt[tr.joint('Body')][0]))/norm(sub(st[sr.joint('head')][0],st[sr.joint('hips')][0]));check(.2<ratio<5,'Implausible rig scale')
 ts,duration=tracks(sd,sb,original_clip(sd,source));frames=math.ceil(duration*30)+1;times=[duration*i/(frames-1) for i in range(frames)];body=tr.joint('Body');feet={tr.joint('Foot.'+side):tr.joint('LowerLeg.'+side) for side in ('L','R')};rotations={i:[] for i in mapping};positions={i:[] for i in [body,*feet]};source_hips=sr.joint('hips');prior={};movement=0
 for t in times:
  sp=dict(sr.rest)
  for (i,p),track in ts.items():
   if i not in sp:continue
   v=sample(track,t,p=='rotation');a,q,s=sp[i]
   if p=='translation':sp[i]=(v,q,s)
   elif p=='rotation':sp[i]=(a,unit(v),s)
   else:check(max(v)-min(v)<.001*max(v) and min(v)>0,'Donor animated nonuniform scale');sp[i]=(a,q,sum(v)/3)
  sw=sr.world_pose(sp);local=dict(tr.rest);world={}
  for i in tr.order:
   pp,pq,ps=world.get(tr.parents.get(i),(V0,Q0,1.));p,q,s=local[i]
   if i in mapping:
    j=mapping[i];delta=qm(sw[j][1],qi(st[j][1]));desired=unit(qm(change_q(delta,src_basis,tar_basis),tt[i][1]));q=unit(qm(qi(pq),desired))
    if i==body:
     disp=mul(change_vector(sub(sw[source_hips][0],st[source_hips][0]),src_basis,tar_basis),ratio);p=mul(rot(qi(pq),sub(add(tt[i][0],disp),pp)),1/ps)
   local[i]=(p,q,s);world[i]=(add(pp,rot(pq,mul(p,ps))),unit(qm(pq,q)),ps*s)
  # Quaternius foot joints are detached from the shin hierarchy: carry them
  # along the posed shin using the real rest offset, not a frozen world foot.
  for i,j in feet.items():
   rp,rq,rs=tt[j];wp,wq,ws=world[j];offset=mul(rot(qi(rq),sub(tt[i][0],rp)),1/rs);desired=add(wp,rot(wq,mul(offset,ws)));pp,pq,ps=world[tr.parents[i]];p,q,s=local[i];local[i]=(mul(rot(qi(pq),sub(desired,pp)),1/ps),q,s)
  for i in mapping:
   q=local[i][1]
   if i in prior and dot(q,prior[i])<0:q=mul(q,-1)
   if rotations[i]:movement=max(movement,1-abs(dot(q,rotations[i][0])))
   prior[i]=q;rotations[i].append(q)
  for i in positions:positions[i].append(local[i][0])
 check(movement>1e-4,'Retarget motion is static');name='EmpireRetarget_'+slot;check(not any(a['name']==name for a in d['animations']),'Retarget name collision');idx=append_accessor(d,buf,[(x,) for x in times],'SCALAR');a={'name':name,'samplers':[],'channels':[]}
 for path,values,kind in [('rotation',rotations,'VEC4'),('translation',positions,'VEC3')]:
  for i,rows in values.items():
   check(all(math.isfinite(v) for row in rows for v in row),'Nonfinite retarget result');o=append_accessor(d,buf,rows,kind);k=len(a['samplers']);a['samplers'].append({'input':idx,'output':o,'interpolation':'LINEAR'});a['channels'].append({'sampler':k,'target':{'node':i,'path':path}})
 d['animations'].append(a);return name,{'sourceClip':source,'frames':frames,'mappedJoints':len(mapping),'duration':duration}


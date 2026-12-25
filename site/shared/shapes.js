// Both shapes share one indexed point cloud. All dimensions are in object space.
const {sin,cos,abs,PI,pow,sqrt} = Math, TAU = PI * 2;
export function rng(seed) {
  return () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296);
}

function star(x, y) {
  let inside = false;
  for (let i = 0; i < 10; i++) {
    let a = i * PI / 5, b = a + PI / 5, r = i % 2 ? .395 : 1, s = 1.395-r;
    let x1=r*sin(a), y1=r*cos(a), x2=s*sin(b), y2=s*cos(b);
    if ((y1 > y) !== (y2 > y) && x < x1+(x2-x1)*(y-y1)/(y2-y1)) inside=!inside;
  }
  return inside;
}

function makeTree(count,random) {
  const pts=[];
  for(let i=-8;i<=8;i++) for(let j=-8;j<=8;j++){
    if(star(i/8.04,j/8.04)) pts.push({x:i*.0199,y:.836+j*.0205,z:0,kind:2,light:.98,size:1.02});
  }
  // The tips of each skirt project both outwards and downwards.
  const layers=[
    {top:.62,h:.59,r:.398,n:68,rows:19,flutes:8,offset:.27},
    {top:.279,h:.608,r:.579,n:90,rows:24,flutes:10,offset:-.12},
    {top:-.05,h:.655,r:.762,n:116,rows:28,flutes:12,offset:.05}
  ];
  for(const {top,h,r,n,rows,flutes,offset} of layers) {
    for(let j=0;j<rows;j++) {
      const v=j/(rows-1);
      for(let i=0;i<n;i++) {
        const shift=(i*.618034%1-.5)*.98;
        const t=Math.max(0,v+shift*(1-v**4)/(rows-1));
        const a=TAU*i/n+offset+.055*t;
        const lobe=Math.asin(cos(a*flutes))*2/PI;
        const reach=t*t*lobe;
        const d=.032+(r-.032)*(.79*t+.21*t*t)+r*.098*reach;
        const light=(.67+.32*random())*(.73+.27*t)*(top>.5?1:.29+.71*Math.min(1,t*1.5))*(.94+.10*cos(a*flutes))*(j===rows-1?1.2:1);
        pts.push({x:d*sin(a),y:top-h*t-.097*r*reach-.028*r*t*t,z:d*cos(a),
          kind:0,light,size:(.52+.58*sqrt(t))*(.9+.2*random())});
      }
    }
  }
  const left = count-pts.length;
  for(let i=0;i<left;i++) {
    const a=TAU*(i%24)/24+Math.floor(i/24)*.038;
    pts.push({x:.101*sin(a),y:-.985+.211*Math.floor(i/24)/Math.ceil(left/24),z:.101*cos(a),
      kind:1,light:.66+.3*random(),size:.87});
  }
  return pts;
}

function makeBoard({light,width,height}) {
  const pts=[];
  for(let i=0;i<light.length;i++) {
    const x=i%width, y=Math.floor(i/width);
    const d=Math.hypot(x-31,y-28);
    const lens=d<22 ? (d>=18?.015:d>=8?.029:.034) : 0;
    const socket=x>98 && y>15 && y<41;
    const value=abs(light[i])/255;
    pts.push({x:x/(width-1)-.5,y:((height-1)*.5-y)/(width-1),
      z:lens+(socket?.009:0)+value*.003, gold:light[i]<0?1:0,
      size:.59+.22*value,light:pow(value,1.16)});
  }
  return pts;
}

export async function geometry(){
  const res=await fetch(new URL('./neo.json',import.meta.url));
  if(!res.ok) throw Error('Could not load the NEO board particle data.');
  const random=rng(1489);
  const board=makeBoard(await res.json()),tree=makeTree(board.length,random);
  for(let i=board.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [board[i],board[j]]=[board[j],board[i]];
  }
  // Random flight paths have real depth. A stagger prevents a hard cut at the silhouettes.
  const normal=()=>random()+random()+random()+random()-2;
  return tree.map((a,i)=>({
    a,b:board[i],u:random(),phase:TAU*random(),freq:1.1+random()*2.1,
    cx:.316*normal(),cy:.294*normal(),cz:.37*normal(),sweep:random()-.5
  }));
}

export type Point={x:number;y:number;z?:number};
export type Gesture='open'|'fist'|'unknown';
export interface HandData { side:'left'|'right'; points:Point[]; gesture:Gesture; confidence:number; }
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
export function gesture(points:Point[]):Gesture {
  if(points.length<21) return 'unknown';
  const wrist=points[0];let extended=0;
  for(const [tip,pip] of [[8,6],[12,10],[16,14],[20,18]]) if(distance(points[tip],wrist)>distance(points[pip],wrist)*1.2) extended++;
  if(distance(points[4],points[17])>distance(points[3],points[17])*1.15) extended++;
  return extended>=3?'open':extended<=1?'fist':'unknown';
}
export function handData(landmarks:Point[][],handedness:{categoryName:string;score:number}[][]):HandData[] {
  return landmarks.map((points,i)=>({side:handedness[i]?.[0]?.categoryName==='Left'?'left':'right',points,gesture:gesture(points),confidence:handedness[i]?.[0]?.score??0}));
}

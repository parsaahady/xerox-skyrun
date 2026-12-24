import type { Vector3 } from 'three';

export interface RingGate { id: number; order: number; distance: number; position: Vector3; normal: Vector3; radius: number; collected: boolean; }
/** Plane crossing is measured on the previous/current segment, never by proximity. */
export function ringCrossing(previous: Vector3, current: Vector3, gate: RingGate, intersection: Vector3): 'inside' | 'outside' | null {
  const px = previous.x - gate.position.x, py = previous.y - gate.position.y, pz = previous.z - gate.position.z;
  const cx = current.x - gate.position.x, cy = current.y - gate.position.y, cz = current.z - gate.position.z;
  const before = px * gate.normal.x + py * gate.normal.y + pz * gate.normal.z;
  const after = cx * gate.normal.x + cy * gate.normal.y + cz * gate.normal.z;
  if (before < 0 || after > 0 || (before === 0 && after === 0)) return null;
  const denominator = after - before;
  const t = denominator === 0 ? 0 : -before / denominator;
  intersection.copy(previous).lerp(current, t);
  return intersection.distanceTo(gate.position) <= gate.radius ? 'inside' : 'outside';
}

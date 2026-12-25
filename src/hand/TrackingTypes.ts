export type Sensitivity = 'low' | 'medium' | 'high';
export type HandLabel = 'Left' | 'Right';
export interface PosePoint { x: number; y: number; z?: number; visibility?: number; presence?: number; }
export interface HandData { landmarks: PosePoint[]; handedness: HandLabel; confidence: number; gesture: string; gestureConfidence: number; }
export interface ControlOutput { steering: number; verticalInput: number; turbo: boolean; trackingValid: boolean; }
export const SENSITIVITY_GAIN: Record<Sensitivity, number> = { low: .75, medium: 1, high: 1.25 };

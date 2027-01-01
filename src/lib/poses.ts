export interface PosePrompt {
  id: 'heart' | 'fingerheart' | 'lean' | 'kiss';
  label: string;
  shortTip: string;
  cueA: string;
  cueB: string;
}

export const POSE_PROMPTS: [PosePrompt, PosePrompt, PosePrompt, PosePrompt] = [
  {
    id: 'heart',
    label: 'Half heart',
    shortTip: 'Curve one hand to the center line',
    cueA: 'Curve your hand against the center seam to draw half a heart.',
    cueB: 'Curve your hand against the seam to close the heart.',
  },
  {
    id: 'fingerheart',
    label: 'Finger heart',
    shortTip: 'Cross thumb & index into a tiny heart',
    cueA: 'Make a cute Korean finger heart beside your cheek and smile.',
    cueB: 'Match with a Korean finger heart on your side.',
  },
  {
    id: 'lean',
    label: 'Lean in',
    shortTip: 'Lean head & shoulders toward the seam',
    cueA: 'Sit straight at screen level and tilt your head gently toward the right line.',
    cueB: 'Lean your head and shoulder gently toward the left line so you meet.',
  },
  {
    id: 'kiss',
    label: 'Blow a kiss',
    shortTip: 'Blow a kiss straight at the camera',
    cueA: 'Look straight at the lens and blow a kiss toward the front camera.',
    cueB: 'Face the camera and blow a kiss right back at the lens.',
  },
];

export const POSE_EXAMPLE_IMAGES: [string, string, string, string] = [
  '/src/assets/images/pose_example_heart_1798746573119.jpg',
  '/src/assets/images/pose_korean_finger_heart_1798807672786.jpg',
  '/src/assets/images/pose_example_lean_1798746573342.jpg',
  '/src/assets/images/pose_kiss_front_match_1798758811149.jpg',
];

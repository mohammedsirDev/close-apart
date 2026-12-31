export interface PosePrompt {
  id: 'heart' | 'peace' | 'lean' | 'kiss';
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
    id: 'peace',
    label: 'Peace sign',
    shortTip: 'Hold a clear V sign next to your face',
    cueA: 'Raise a clear peace sign beside your cheek and smile.',
    cueB: 'Match with a peace sign beside your cheek on your side.',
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
    shortTip: 'Send a gentle kiss toward the center line',
    cueA: 'Hold one hand near your lips and blow a kiss toward the right seam.',
    cueB: 'Hold one hand near your lips and blow a kiss toward the left seam.',
  },
];

export const POSE_EXAMPLE_IMAGES: [string, string, string, string] = [
  '/src/assets/images/pose_example_heart_1798746573119.jpg',
  '/src/assets/images/pose_example_peace_1798746575047.jpg',
  '/src/assets/images/pose_example_lean_1798746573342.jpg',
  '/src/assets/images/pose_example_kiss_1798750058571.jpg',
];

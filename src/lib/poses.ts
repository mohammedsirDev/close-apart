export interface PosePrompt {
  id: 'heart' | 'peace' | 'lean' | 'pinky';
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
    id: 'pinky',
    label: 'Pinky promise',
    shortTip: 'Hook your pinky to the center line',
    cueA: 'Reach one hand in and hook your pinky finger against the center line.',
    cueB: 'Hook your pinky against the center line to link together.',
  },
];

export const POSE_EXAMPLE_IMAGES: [string, string, string, string] = [
  '/src/assets/images/pose_example_heart_1798746573119.jpg',
  '/src/assets/images/pose_example_peace_1798746575047.jpg',
  '/src/assets/images/pose_example_lean_1798746573342.jpg',
  '/src/assets/images/pose_example_pinky_1798758006077.jpg',
];

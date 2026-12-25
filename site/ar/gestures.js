import {measureHand} from '../shared/hand.js';

export function posture(lm,aspect=1){
  const measures=measureHand(lm,aspect);
  if(!measures)return null;
  const {distance,span,straight,curled}=measures;
  // A closed fist can also bring tips 4 and 8 close. For a pinch the
  // index tip must reach away from the palm, even with the other fingers bent.
  const gap=distance(4,8)/span;
  const outsidePalm=distance(0,8)>span*(curled===4?1.06:.83);
  if(gap<.32 && outsidePalm && distance(5,8)>.31*span)return 'neo';
  if(straight===4 && gap>.48)return 'tree';
  return 'ball';
}

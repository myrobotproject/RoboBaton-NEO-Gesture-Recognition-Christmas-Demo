import {measureHand} from '../shared/hand.js';

export function posture(lm,aspect=1){
  const measures=measureHand(lm,aspect);
  if(!measures)return null;
  const {distance,span,straight,curled}=measures;
  const liftedThumb=distance(4,9)>span*1.09 && distance(0,4)>span*1.26 && distance(4,5)>.67*span;
  const pinched=distance(4,8)<span*.38;
  if(straight>=3 && !pinched && !curled)return 'tree';
  if(curled===4 && !liftedThumb)return 'neo';
  return 'other';
}

// A visual oscillator only: no movement, simulation or position feedback.
const timeBias=[.11,.47,.28,.76,.63,.04,.91,.36,.55,.83];
const pace=[.91,1.11,1.04,.86,1.16,.97,1.09,.94,1.19,.89];
const posture={stand:4.2,sit:4.8,sleep:5.6};
const clamp=v=>Math.max(0,Math.min(1,v));
const smooth=v=>{v=clamp(v);return v*v*(3-2*v);};
export function breathingLevel(id,pose,time,n=13){
  if(!/^(0[1-9]|10)$/.test(id)||!Object.hasOwn(posture,pose)||
     !Number.isFinite(time)||time<0||!Number.isInteger(n)||n<2)return 0;
  const i=Number(id)-1;
  const length=posture[pose]*pace[i];
  const phase=(time/length+timeBias[i]+.055*Math.sin(time/(15+i*.73)+i*1.2))%1;
  const amount=phase<.32?smooth(phase/.32):phase<.84?1-smooth((phase-.32)/.52):0;
  return Math.round((n-1)*amount);
}
export function breathingPose(intent){
 if(intent==='stand'||intent==='still')return 'stand';
 if(intent==='sit')return 'sit';
 if(intent==='sleep'||intent==='lie'||intent==='loaf')return 'sleep';
 return null;
}

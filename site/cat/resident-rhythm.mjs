// Visual casting only. These are invented animation traits, not records
// about the individual cats or their population.
const pace=[.94,.86,1.06,.90,1.07,.91,.98,1.04,.88,1.01];
const rest=[1.09,1.17,.99,1.11,1.01,1.16,1.04,1.02,1.15,1.07];
const wash=[.56,.72,.49,.62,.43,.75,.56,.47,.65,.58];
const eyes=[.42,.26,.67,.57,.45,.31,.62,.71,.37,.54];
const stretch=[.37,.50,.33,.62,.41,.28,.50,.43,.53,.36];

export function residentRhythm(id, night=false, rain=0) {
  const known=typeof id==='string'&&/^(0[1-9]|10)$/.test(id);
  const i=known?Number(id)-1:0;
  const wet=Number.isFinite(rain)?Math.max(0,Math.min(1,rain)):0;
  return {
    pace:pace[i]*(1-wet*.08),
    rest:rest[i]*(1+wet*.11+(night?.055:0)),
    wash:wash[i]*(1-wet*.58),
    look:eyes[i]*(1-wet*.31),
    stretch:stretch[i]*(1-wet*.50),
    yawn:.27+(i*7%9)*.039,
    beat:1.44+(i*7%11)*.073,
    burst:2+(i*5%4),
    pause:1.9+(i*13%11)*.113,
  };
}

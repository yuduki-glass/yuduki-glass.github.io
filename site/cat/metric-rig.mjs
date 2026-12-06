// Atlas measurements and individual sizes are display design, never observations.
const rigBodyLengthM = .439438;
const rigShoulderHeightM = .253;
const rigCellWidth = 192;
const rigCellHeight = 150;
const rigWidthModelM = .81;
const modelPerLegacyCell = .65;
const legacyCellWidth = 128;

// These fixed factors persist across every pose and direction. The slightly
// larger 03 is an existing visual design cue, not a measured animal.
const adultDesign = Object.freeze({
  '01': .96, '02': 1.025, '03': 1.115, '04': 1.045, '05': .94,
  '06': 1.065, '07': .995, '08': 1.080, '09': .92, '10': 1.010,
});

export const catDimensionSource = Object.freeze({
  designOnly:true,
  realPopulation:'Tasmanian free-roaming domestic cats',
  sampledAverageShoulderM:.2525,
  sampledAverageLengthM:.4748,
  reference:'https://pubmed.ncbi.nlm.nih.gov/38952652/',
  modelShoulderDefinition:'Idle 0 upper midline over chest, approximately 0.253 m above paw sole',
  modelLengthDefinition:'Idle 0 snout tip to Tail1 bone root along standing body axis',
  modelShoulderHeightM:rigShoulderHeightM,
  modelBodyLengthM:rigBodyLengthM,
  modelAtlasWidthM:rigWidthModelM,
  modelAtlasCell:Object.freeze([rigCellWidth,rigCellHeight]),
  modelAtlasPitchDegrees:14,
});

export const catMetricProfiles = Object.freeze(Object.fromEntries(
  Object.entries(adultDesign).map(([id,modelScale])=>[id,Object.freeze({
    id,
    modelScale,
    shoulderHeightM:rigShoulderHeightM*modelScale,
    bodyLengthM:rigBodyLengthM*modelScale,
    source:'visual-design-assumption',
  })]),
));

export function catDimensions(id) {
  return Object.hasOwn(catMetricProfiles,id) ? catMetricProfiles[id] : null;
}

// The bake shifts the 3D root before each bank is rendered. This table inverts
// that registration only: no pose-dependent rescaling or alpha measurement.
export function rigGroundAnchorY(action) {
  switch(action){
    case 'lie': case 'sleep': case 'crawl': case 'settle': return 94;
    case 'sit': case 'groom': case 'yawn': return 103;
    default: return 115;
  }
}

// Input is the local perspective scale of the contact point, in canvas-scene
// px/virtual metre; CSS/device resolution must not appear in this function.
export function rigFrameGeometry(scenePixelsPerMetre,id,action='stand') {
  const metric=catDimensions(id);
  if(!metric || !Number.isFinite(scenePixelsPerMetre) || scenePixelsPerMetre<=0) return null;
  const scenePxPerModelM=scenePixelsPerMetre*metric.modelScale;
  const pxPerAtlasPx=scenePxPerModelM*rigWidthModelM/rigCellWidth;
  const gaitSize=scenePxPerModelM*modelPerLegacyCell/legacyCellWidth;
  return {
    left: -rigCellWidth/2*pxPerAtlasPx,
    top: -rigGroundAnchorY(action)*pxPerAtlasPx,
    width: rigCellWidth*pxPerAtlasPx,
    height: rigCellHeight*pxPerAtlasPx,
    pxPerAtlasPx,
    gaitSize,
    legacyScale:gaitSize,
    metric,
  };
}

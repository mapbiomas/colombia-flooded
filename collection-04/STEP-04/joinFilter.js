/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 4 - CROSS-CUTTING: FLOODED
 * STEP 04-1: JOIN FILTER
 * ==============================================================================
 * @version       1.0
 * @update        December 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Joins the Collection 3 flooded base classification (binarized
 *                to 6 / 27) with new years from the Collection 4 RF
 *                classification. The Col3 base provides the full 1985–2023
 *                time series; Col4 bands are overlaid for joinYears (typically
 *                2024–2025). Optional polygon-based year-range overrides
 *                (remapPolygons) replace Col3 bands with Col4 values within
 *                user-defined geometries and year spans.
 * @inputs        - Col3 flooded integration image (FLOODED_V1)
 *                - Col4 RF classification (clasificacion/)
 * @outputs       - Earth Engine Asset: joined classification image saved to
 *                  'COLECCION4/TRANSVERSALES/FLOODED/clasificacion-ft/'
 * @geom_struct   REMAP POLYGONS (e.g. incluir_24_2018_2019):
 *                Each item must be a FeatureCollection imported in the Code
 *                Editor. Each feature must contain 't0' and 't1' properties
 *                (integer years) defining the override year range.
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode:    30430,
  country:       'COLOMBIA',
  previewYears:  [2023],
  versionInput:  '1',   // Col4 RF classification version
  versionOutput: '11',
  joinYears:     [2024, 2025],
  remapPolygons: [
    typeof incluir_24_2018_2019 !== 'undefined' ? incluir_24_2018_2019 : null
  ].filter(function(r) { return r !== null; })
};

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var palettes = require('users/kahuertas/mapbiomas-colombia:mapbiomas-colombia/collection-4/modules/Palettes.js');
var mapbiomasPalette = palettes.get('colombiaCol4');

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';

var assets = {
  regionsWetland:   basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/WETLANDS/ClasificacionRegionesInundables2024C2',
  regionesMosaicos: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
  col3Flooded:      'projects/mapbiomas-colombia/assets/LULC/COLECCION3/INTEGRACION/COLOMBIA-3',
  inputPath:        basePath + 'LULC/COLECCION4/TRANSVERSALES/FLOODED/clasificacion',
  outputAsset:      basePath + 'LULC/COLECCION4/TRANSVERSALES/FLOODED/clasificacion-ft/'
};

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var region  = getRegion(assets.regionsWetland, param.regionCode);
var mosaics = getMosaic(region.vector);

// Col3 base: binarize to 6 (flooded) / 27 (non-flooded)
var col3Base = ee.Image(assets.col3Flooded);
col3Base = col3Base
  .where(col3Base.eq(6),  6)
  .where(col3Base.neq(6), 27)
  .updateMask(region.rasterMask);
print('Col3 base (binarized):', col3Base);

// Col4 RF classification
var col4Classification = ee.ImageCollection(assets.inputPath)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .mosaic();
print('col4Classification',col4Classification)
// Select only joinYears bands from Col4
var joinBandNames = param.joinYears.map(function(year) {
  return 'classification_' + year;
});
var col4JoinBands = col4Classification.select(joinBandNames);
print('Col4 join bands:', col4JoinBands);

// Join: Col3 base + Col4 new-year bands (Col4 overrides where band names overlap)
var joined = col3Base.addBands(col4JoinBands, null, true).updateMask(region.rasterMask);
print('Joined (before remap):', joined);

// ==============================================================================
// 4. PROCESSING — POLYGON-BASED YEAR OVERRIDES
// ==============================================================================

var yearsAll = ee.List.sequence(1985, 2025);

param.remapPolygons.forEach(function(fea) {
  var props = fea.getInfo().features[0].properties;
  var t0    = props.t0;
  var t1    = props.t1;

  var overrideBands = filterYears(yearsAll, t0, t1).getInfo()
    .map(function(y) { return 'classification_' + y; });

  var clasOverride = col4Classification.clip(fea);

  overrideBands.forEach(function(band) {
    var baseband  = joined.select(band);
    var overBand  = clasOverride.select(band);
    baseband = baseband.where(overBand.eq(6), overBand);
    joined   = joined.addBands(baseband, null, true);
  });
});

// ==============================================================================
// 5. EXPORT
// ==============================================================================

var outputImageName = 'FLOODED-' + param.country + '-' + param.regionCode + '-' + param.versionOutput;

joined = joined
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process',     'join filter')
  .set('step',        'S04-1');

print('OUTPUT: ' + outputImageName, joined);

Export.image.toAsset({
  image:            joined,
  description:      outputImageName,
  assetId:          assets.outputAsset + outputImageName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.vector.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

Map.setOptions('SATELLITE');

param.previewYears.forEach(function(year) {
  var vis = {
    bands:   ['classification_' + year],
    min:     0,
    max:     mapbiomasPalette.length - 1,
    palette: mapbiomasPalette,
    format:  'png'
  };

  var mosaicYear = mosaics
    .filter(ee.Filter.eq('year', year))
    .mosaic()
    .clip(region.vector);

  Map.addLayer(mosaicYear, {
    bands: ['swir1_median', 'nir_median', 'red_median'],
    gain: [0.08, 0.06, 0.2]
  }, 'Mosaic ' + year, false);

  if (year < 2024) {
    Map.addLayer(col3Base,  vis, 'Col3 base — '   + year, false);
  }
  Map.addLayer(joined, vis, 'Col4 joined — ' + year, false);
});

Map.addLayer(region.vector.style({ color: 'ffffff', fillColor: 'ff000000' }), {}, 'Region');

Map.add(ui.Label('Flooded Col4 - Join Filter - Region ' + param.regionCode, {
  stretch: 'horizontal', textAlign: 'center', fontWeight: 'bold', fontSize: '10px'
}));

// ==============================================================================
// FUNCTIONS
// ==============================================================================

/**
 * Filters a server-side year list to the inclusive range [startYear, endYear].
 */
function filterYears(years, startYear, endYear) {
  return years.filter(ee.Filter.and(
    ee.Filter.gte('item', startYear),
    ee.Filter.lte('item', endYear)
  ));
}

/**
 * Generates the region of interest vector and raster mask.
 */
function getRegion(regionPath, regionCode) {
  var regionData = ee.FeatureCollection(regionPath)
    .filter(ee.Filter.eq('id_regionC', regionCode));
  var regionMask = regionData
    .map(function(item) { return item.set('version', 1); })
    .reduceToImage(['version'], ee.Reducer.first());
  return { vector: regionData, rasterMask: regionMask };
}

/**
 * Retrieves and clips image mosaics to the region of interest.
 */
function getMosaic(regionObj) {
  var mosaicsColPaths = [
    'projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3-ct',
    'projects/mapbiomas-raisg/MOSAICOS/mosaics-6',
    'projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3',
    'projects/mapbiomas-raisg/MOSAICOS/col-amazonia-pathrow'
  ];

  var mergedMosaics = ee.ImageCollection(mosaicsColPaths[0])
    .merge(ee.ImageCollection(mosaicsColPaths[1]))
    .merge(ee.ImageCollection(mosaicsColPaths[2]))
    .merge(ee.ImageCollection(mosaicsColPaths[3]))
    .filter(ee.Filter.eq('country', 'COLOMBIA'));

  var regionMosaics = ee.FeatureCollection(assets.regionesMosaicos);

  return mergedMosaics.filterBounds(regionObj).map(function(img) {
    return img
      .clip(regionMosaics.filter(ee.Filter.eq('id_region', img.get('region_code'))))
      .clip(regionObj);
  });
}

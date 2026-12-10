/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 4 - CROSS-CUTTING: FLOODED
 * STEP 04: GAPFILL FILTER
 * ==============================================================================
 * @version       1.0
 * @update        December 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Applies the temporal gap fill filter (GapFill) to cover information
 *                gaps in the classification of the cross-cutting theme.
 * @inputs        - Cross-cutting theme classification (by region and version)
 *                - Region vector FeatureCollection
 * @outputs       - Earth Engine Asset: gap-filled classification image
 *                - Earth Engine Asset: gapfill metadata (temporal origin of each pixel)
 * @history
 * Update  05/2025  Cycle 1 gap fill for the cross-cutting theme
 * Update  02/2026  Collection 4
 * ==============================================================================
 */

// ==============================================================================================
// 1. CONFIGURATION PARAMETERS
// ==============================================================================================

var param = {
  regionId: 30407,
  country: 'COLOMBIA',
  year_view: [2024],
  version_input: 11,
  version_output: 2,
  transversal_id: 6,

  years_exclusion:[
              1992,2020,2025
              ],
};

var transversales = {
  15: 'PASTOS',
  18: 'AGRICULTURA',
  24: 'URBANO',
  30: 'MINERIA',
  11: 'WETLAND',
  6:  'FLOODED'
};


// ==============================================================================================
// 2. MODULE IMPORTS AND VARIABLE DEFINITIONS
// ==============================================================================================

// Directories and Functions
var paths_directory = require('users/kahuertas/mapbiomas-colombia:mapbiomas-colombia/collection-4/modules/CollectionDirectories.js').paths;
var paths_functions = require('users/kahuertas/mapbiomas-colombia:mapbiomas-colombia/collection-4/modules/CollectionFunctions.js');
var palette = require('users/kahuertas/mapbiomas-colombia:mapbiomas-colombia/collection-4/modules/Palettes.js').get('colombiaCol4');

// Asset paths
var _regions = paths_directory.flooded_regiones;
var result_class = paths_directory.flooded_class;
var output_ciclo1 = paths_directory.flooded_filtros_c1;

// Imported functions
var getRegion = paths_functions.getRegion;
var getMosaic = paths_functions.getMosaic;
var all_years = paths_functions.all_years;

// Global Variables
var regionId       = param.regionId;
var transversal_id = param.transversal_id;
var transversal_name = transversales[transversal_id];
var country          = param.country;
var years            = all_years;
var yearsPreview          = param.year_view;
var regiones              = getRegion(_regions, '', regionId);
var regionsLayer          = regiones.vector;
var regionsRaster         = regiones.rasterMask;

// ==============================================================================================
// 3. PROCESSING
// ==============================================================================================

// 3.1. Input classification loading
// ----------------------------------------------------------------------------------------------
var image_transversal;

if (param.inputVersion == 1 || param.inputVersion == 1) {
  image_transversal = ee.ImageCollection(result_class)
    .filter(ee.Filter.eq('region', regionId))
    .mosaic();
} else {
  image_transversal = ee.ImageCollection(output_ciclo1)
    .filter(ee.Filter.eq('code_region', regionId))
    .filter(ee.Filter.eq('version', param.version_input))
    .filter(ee.Filter.neq('descripcion', 'gapfill metadata'))
    .mosaic();
}
// print(image_transversal)
var image_ = image_transversal

var bandNamesExclude = ee.List(
  param.years_exclusion.map(
      function (year) {
          return 'classification_' + String(year);
      }
  )
).getInfo();

var bandNamesExclude_ = bandNamesExclude

var mosaics = getMosaic(regionsLayer)

var bandNames = ee.List(
  years.map(
    function (year) { return 'classification_' + year.toString() }
  )
);

// Insert pixel 0 for mask
var classif = ee.Image();
var bandnameReg = image_.bandNames().getInfo();

var filtered_bands = bandnameReg.filter(function(band) {
  return bandNamesExclude.indexOf(band) === -1;
  // return band !== 'classification_1992';
});


filtered_bands.forEach(
  function (bandName) {

    var selected = image_.select(bandName);

    var newImage = ee.Image(0)
      .updateMask(regionsRaster)
      .where(selected.gt(0), 27)
      .where(selected.eq(transversal_id).or(selected.eq(1)), transversal_id);
    
    var band0 = newImage.updateMask(newImage.unmask().neq(0));


    classif = classif.addBands(band0.rename(bandName));
  }
);

image_ = classif.select(filtered_bands);

// generate a histogram dictionary of [bandNames, image.bandNames()]
var bandsOccurrence = ee.Dictionary(
  bandNames
    .cat(image_.bandNames())
    .reduce(ee.Reducer.frequencyHistogram())
);


// insert a masked band 
var bandsDictionary = bandsOccurrence.map(
  function (key, value) {
    return ee.Image(
      ee.Algorithms.If(
        ee.Number(value).eq(2),
        image_.select([key]).byte(),
        ee.Image().rename([key]).byte().updateMask(image_.select(0))
      )
    );
  }
);

// convert dictionary to image
var imageAllBands = ee.Image(
  bandNames.iterate(
    function (band, image) {
      return ee.Image(image).addBands(bandsDictionary.get(ee.String(band)));
    },
    ee.Image().select()
  )
);

// generate image pixel years
var imagePixelYear = ee.Image.constant(years)
    .updateMask(imageAllBands)
    .rename(bandNames);

var applyGapFill = paths_functions.applyGapFill_transversal

// apply the gap fill
var imageFilledtnt0 = applyGapFill(imageAllBands, bandNames);
var imageFilledYear = applyGapFill(imagePixelYear, bandNames);

// --------------------------------------------------------------------------------------------
// Restore original (unprocessed) data for the excluded years.
// --------------------------------------------------------------------------------------------

if (bandNamesExclude_.length > 0) {

  // 1) Filtered classification: replaces the excluded years with the original classification
  var temporal_complete = ee.Image(image_transversal.select(bandNamesExclude_));
  var imageFilledtnt0_temp = imageFilledtnt0.addBands(temporal_complete, bandNamesExclude_, true);
  imageFilledtnt0 = imageFilledtnt0_temp.select(bandNames);

  // 2) Year metadata: marks the excluded years as "their own year" (not filled),
  //    only where the original classification has valid data.
  var excludedYearsList = param.years_exclusion;
  var imagePixelYearExcluded = ee.Image.constant(excludedYearsList)
    .rename(bandNamesExclude_)
    .updateMask(temporal_complete.mask());

  var imageFilledYear_temp = imageFilledYear.addBands(imagePixelYearExcluded, bandNamesExclude_, true);
  imageFilledYear = imageFilledYear_temp.select(bandNames);
}

/**
 * visualizations
 */
Map.setOptions('SATELLITE');

yearsPreview.forEach(function(year) {
  
  var selector = 'classification_' + year;
  var img_check = image_.select(selector).eq(transversal_id).selfMask().multiply(transversal_id)
  
  var imageFilledtnt0_check = imageFilledtnt0.select(selector).eq(transversal_id).selfMask().multiply(transversal_id)
  
  var mosCol = mosaics.filter(ee.Filter.eq('year', year));

  if (mosCol.size().getInfo() > 0) {
    Map.addLayer(mosCol.mosaic(),
                  { bands: ['swir1_median', 'nir_median', 'red_median'],
                  gain: [0.08, 0.06, 0.2] }, 
                  'Mosaic' + year); 
  } else {
    print('No mosaic for year:', year);
  }

  if (filtered_bands.indexOf(selector) > -1) {
    Map.addLayer(
      image_,
      {
        'bands': [selector],
        'min': 0,
        'max': palette.length - 1,
        'palette': palette,
        'format': 'png'
      },
      'Original class ' + year,
      false
    );
  }
  
  Map.addLayer(
    imageFilledtnt0,
    {
      'bands': [selector],
      'min': 0,
      'max': palette.length - 1,
      'palette': palette,
      'format': 'png'
    },
    'Filtered class ' + year
  );
  
});


var name_output = transversal_name+'-'+country+'-'+regionId+'-'+param.version_output;
/**
  * Export images to asset
  */
imageFilledtnt0 = imageFilledtnt0.select(bandNames)
  .set({
    code_region: regionId,
    pais: country,
    version: param.version_output,
    descripcion: 'gapfill',
    cover: transversal_name
  });
  
print('INPUT: ', image_);
print('OUTPUT: ', imageFilledtnt0);

Export.image.toAsset({
  image: imageFilledtnt0,
  description: name_output,
  assetId:  output_ciclo1 +'/'+ name_output,
  pyramidingPolicy: { '.default': 'mode' },
  region: regionsLayer.geometry().bounds(),
  scale: 30,
  maxPixels: 1e13
});

Export.image.toAsset({
    'image': imageFilledYear
        .set('code_region', regionId)
        .set('pais', country)
        .set('version',  param.version_output)
        .set('descripcion', 'gapfill metadata')
        .set('paso', 'S04-1'),
    'description': name_output+'-metadata',
    'assetId': output_ciclo1 +'/'+ name_output + '-metadata',
    'pyramidingPolicy': {
        '.default': 'mode'
    },
    'region': regionsLayer.geometry().bounds(),
    'scale': 30,
    'maxPixels': 1e13
});
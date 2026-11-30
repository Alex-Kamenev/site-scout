import {studyData} from './snapshot-catalog.mjs';

export const study = Object.freeze({
  release: studyData.release,
  bounds: Object.freeze(studyData.bounds),
  contextBounds: Object.freeze(studyData.contextBounds),
  center: Object.freeze(studyData.center),
  defaultCategory: 'coffee',
  defaultRadius: 0.5,
  defaultBudget: 3500,
  maxBudget: 10_000_000,
  heatStep: 0.004,
  radiusOptions: Object.freeze([[0.25, '¼ mile'], [0.5, '½ mile'], [0.75, '¾ mile'], [1, '1 mile']]),
});

export const concepts = Object.freeze(studyData.concepts);
export const activityCategories = Object.freeze(studyData.activityCategories);

export const scoring = Object.freeze({
  activityWeight: 0.55,
  searchWeight: 0.45,
  leaseMapWeight: 0.65,
  activityDensityCap: 600,
  competitorDensityHalfWeight: 15,
  neighborDensityWeight: 0.65,
  minimumSignals: 3,
  minimumCategoryPlaces: 5,
  minimumLeasePeers: 2,
  leaseAccessWeight: 0.20,
  accessSignals: Object.freeze([
    ['walkResidents', 12_000, 0.45], ['driveResidents', 160_000, 0.35], ['busRoutes', 10, 0.20],
  ]),
});

export const inputLimits = Object.freeze({
  dataBytes: Object.freeze({
    places: 2_500_000, basemap: 3_000_000, market: 32_768, history: 32_768, trends: 8192, comparison: 4096,
    access: 8192, traffic: 1_500_000, zoning: 32_768, demographics: 32_768, taxes: 8192,
  }),
  placeRows: 20_000,
  roadRows: 30_000,
  waterRows: 300,
  contextRoadRows: 12_000,
  studyRows: 24,
  leaseRows: 100,
  trafficRows: 2500,
  inputLabel: 160,
});

export const listingHosts = Object.freeze({
  CommercialCafe: 'www.commercialcafe.com',
  Crexi: 'www.crexi.com',
  LoopNet: 'www.loopnet.com',
  Thalhimer: 'thalhimer.com',
});

export const financeExample = Object.freeze({ticket: 16, variableCost: 6, fixed: 4200, days: 26});

// BLS Consumer Expenditure Survey, 2025 income before taxes table, food away from home.
export const diningSpending = Object.freeze({
  year: 2025,
  source: 'https://www.bls.gov/cex/tables/calendar-year/mean-item-share-average-standard-error/cu-income-before-taxes-2025.xlsx',
  incomeBands: Object.freeze([
    ['Under $15,000', 1768],
    ['$15,000–$29,999', 1365],
    ['$30,000–$39,999', 2088],
    ['$40,000–$49,999', 2285],
    ['$50,000–$69,999', 3120],
    ['$70,000–$99,999', 3720],
    ['$100,000–$149,999', 4912],
    ['$150,000–$199,999', 5678],
    ['$200,000 or more', 9053],
  ]),
});

export const neighborhoodContext = Object.freeze({
  population: {
    source: 'https://www.census.gov/data/datasets/time-series/demo/popest/2020s-counties-total.html',
    'Richmond city': [234_807, 237_257],
    'Hanover County': [115_553, 116_423],
  },
  youngChildren: {
    source: 'https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/counties/asrh/cc-est2025-agesex-51.csv',
    'Richmond city': [13_592, 13_434],
    'Hanover County': [5_827, 5_787],
  },
  richmondRetail: {
    source: 'https://data.bls.gov/cew/data/api/2025/a/area/51760.csv',
    establishments: [768, 767],
  },
  campuses: {
    'f21d367e-8aa3-424a-b4e6-5cbb0e9834b6': {name: 'VCU Monroe Park Campus', source: 'https://maps.vcu.edu/'},
    '44968132-f58d-45e4-af93-bbb9c4d5427f': {name: 'VCU MCV Campus', source: 'https://maps.vcu.edu/'},
    '8d95a1dc-73b1-43ce-96b0-21099fc8a2ca': {name: 'Virginia Union University', source: 'https://www.vuu.edu/about-union/virtual-tour'},
  },
});

export const trafficBands = Object.freeze([
  {below: 10_000, color: '#087d72', label: 'Under 10,000'},
  {below: 30_000, color: '#1e5ead', label: '10,000 to 29,999'},
  {below: Infinity, color: '#673987', label: '30,000 or more'},
]);

export const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-src 'none'";

import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildBusinessCatalog, businessTag, foodAndDrinkIdeas, mappedCategoryName, searchBusinessCatalog} from '../dist/business-catalog.mjs';
import {distanceMiles, marketPlaces} from '../dist/model.mjs';

const {records} = JSON.parse(await readFile(new URL('../dist/data/places.json', import.meta.url)));
const catalog = buildBusinessCatalog(records);
assert.ok(catalog.length >= 100, 'The Richmond catalog supports at least 100 distinct business types.');
assert.equal(new Set(catalog.map(idea => idea.id)).size, catalog.length);
assert.ok(catalog.every(idea => idea.tag === mappedCategoryName(idea.id) && idea.group && idea.places.length));
assert.deepEqual(buildBusinessCatalog([]), []);
assert.equal(businessTag('restaurant', 'pizza_restaurant'), 'pizza_restaurant');
assert.equal(businessTag('restaurant', null), 'restaurant');
assert.equal(businessTag('park', 'park'), null);

const [pizza] = searchBusinessCatalog(catalog, {query: 'pizza', group: 'Restaurants'});
assert.equal(pizza.id, 'overture:pizza_restaurant');
const taggedPizza = records.filter(row => (row[5] ?? row[4]) === 'pizza_restaurant');
assert.deepEqual(pizza.places.map(place => place.id), taggedPizza.filter(row => row[6] === null || row[6] === 'open').map(row => row[0]));
assert.deepEqual(pizza.closedPlaces.map(place => place.id), taggedPizza.filter(row => row[6] === 'permanently_closed').map(row => row[0]));
assert.equal(searchBusinessCatalog(catalog, {query: 'cafe'})[0].label, 'Café');
assert.deepEqual(searchBusinessCatalog(catalog, {query: 'pizza', group: 'Fitness'}), []);

const {zones, leases} = JSON.parse(await readFile(new URL('../dist/data/market.json', import.meta.url)));
const {weeklyAverages} = JSON.parse(await readFile(new URL('../dist/data/comparison.json', import.meta.url)));
const jacksonWard = zones.find(site => site.name === 'Jackson Ward');
const stonewall = leases.find(site => site.id === 'stonewall');
const nearbyFoodCounts = site => foodAndDrinkIdeas.map(id => marketPlaces(records, id)
  .filter(place => place.competitor && distanceMiles(place, site) <= 0.5).length);
assert.equal(new Set(foodAndDrinkIdeas).size, 10);
assert.deepEqual(foodAndDrinkIdeas.filter(id => Object.hasOwn(weeklyAverages, id)).sort(), Object.keys(weeklyAverages).sort());
assert.deepEqual(nearbyFoodCounts(jacksonWard), [10, 2, 1, 18, 7, 8, 4, 1, 1, 2]);
assert.deepEqual(nearbyFoodCounts(stonewall), [2, 0, 0, 0, 0, 4, 0, 0, 0, 0]);

for (const id of ['coffee', 'overture:../pizza', 'overture:__proto__', 'overture:pizza\n', `overture:${'a'.repeat(81)}`]) {
  assert.equal(mappedCategoryName(id), null);
}
console.log(`Verified ${catalog.length} Overture business types, category search, and operating-status handling.`);

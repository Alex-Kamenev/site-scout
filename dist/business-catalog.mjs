const categoryGroups = {
  restaurant: 'Restaurants', fast_food_restaurant: 'Restaurants', food_court: 'Restaurants',
  cafe: 'Cafés and quick bites', coffee_shop: 'Cafés and quick bites', casual_eatery: 'Cafés and quick bites',
  bar: 'Bars and nightlife', personal_or_beauty_service: 'Beauty and personal services',
  fashion_and_apparel_store: 'Retail and apparel', shopping: 'Retail and apparel',
  convenience_store: 'Grocery and specialty food', food_and_beverage_store: 'Grocery and specialty food',
  hotel: 'Hotels and lodging', lodging: 'Hotels and lodging', gym: 'Fitness',
  art_gallery: 'Arts and entertainment', arts_and_entertainment: 'Arts and entertainment', music_venue: 'Arts and entertainment',
};

const labels = {
  afghani_restaurant: 'Afghan restaurant', arts_and_entertainment: 'Arts and entertainment venue',
  band_orchestra_symphony: 'Band, orchestra, or symphony', cafe: 'Café',
  designer_clothing: 'Designer clothing store', jazz_and_blues_venue: 'Jazz and blues venue',
  kids_hair_salon: 'Kids’ hair salon', mens_clothing_store: 'Men’s clothing store',
  personal_or_beauty_service: 'Personal or beauty service', pizza_restaurant: 'Pizzeria',
  ramen_restaurant: 'Ramen shop', restaurant: 'Restaurant (general)', service_apartment: 'Serviced apartment',
  shopping: 'Retail (general)', soul_food: 'Soul food restaurant', t_shirt_store: 'T-shirt store',
  texmex_restaurant: 'Tex-Mex restaurant', womens_clothing_store: 'Women’s clothing store',
};

export const foodAndDrinkIdeas = Object.freeze([
  'pizza', 'sushi', 'ramen', 'coffee', 'bar', 'overture:bakery', 'overture:burger_restaurant',
  'overture:taco_restaurant', 'overture:ice_cream_shop', 'overture:breakfast_and_brunch_restaurant',
]);

/** Accept only bounded ASCII tags of the form used in the Places taxonomy. */
export function mappedCategoryName(id) {
  return typeof id === 'string' ? /^overture:([a-z][a-z0-9_]{0,79})$/.exec(id)?.[1] ?? null : null;
}

/** Use the primary business tag when Overture supplies one. */
export function businessTag(basic, detail) {
  return Object.hasOwn(categoryGroups, basic) ? mappedCategoryName(`overture:${detail ?? basic}`) : null;
}

/** Turn the release’s primary Overture taxonomy tags into a browsable list of business types. */
export function buildBusinessCatalog(records) {
  const categories = new Map();
  for (const [id, name, longitude, latitude, basic, detail, status] of records) {
    const tag = businessTag(basic, detail);
    if (!tag) continue;
    if (!categories.has(tag)) {
      const label = Object.hasOwn(labels, tag) ? labels[tag] : tag.replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
      categories.set(tag, {id: `overture:${tag}`, tag, label, group: categoryGroups[basic], places: [], closedPlaces: []});
    }
    const place = {id, name, longitude, latitude, status, competitor: true};
    const entry = categories.get(tag);
    if (status === 'open' || status === null) entry.places.push(place);
    if (status === 'permanently_closed') entry.closedPlaces.push(place);
  }
  return Array.from(categories.values()).filter(entry => entry.places.length)
    .sort((a, b) => a.label.localeCompare(b.label, 'en') || a.id.localeCompare(b.id));
}

const searchable = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/['’]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

/** Filter on plain words from either the display name or the original category tag. */
export function searchBusinessCatalog(catalog, {query = '', group = ''} = {}) {
  const words = searchable(query.slice(0, 100)).split(' ').filter(Boolean);
  return catalog.filter(idea => {
    if (group && idea.group !== group) return false;
    const text = searchable(`${idea.label} ${idea.tag}`);
    return words.every(word => text.includes(word));
  });
}

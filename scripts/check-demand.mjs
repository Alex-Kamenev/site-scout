import assert from 'node:assert/strict';
import {assessDemandTarget, createDemandStore, createDemandTargetStore, demandCsv, validateDemandEntry} from '../dist/demand.mjs';

const first = {siteId: 'belmont', date: '2026-11-29', walkIns: 12, paidPreorders: null, deliveryOrders: 0};
const second = {...first, siteId: 'raven', walkIns: null, paidPreorders: 3, deliveryOrders: 5};
assert.deepEqual(validateDemandEntry({...first, unwanted: 'extra'}), first);
assert.equal(validateDemandEntry({...first, date: '2026-02-29'}), null);
assert.equal(validateDemandEntry({...first, siteId: '../external'}), null);
assert.equal(validateDemandEntry({...first, walkIns: -1}), null);
assert.equal(validateDemandEntry({...first, walkIns: 1.5}), null);
assert.equal(validateDemandEntry({...first, walkIns: 1_000_001}), null);
assert.equal(validateDemandEntry({...first, walkIns: null, deliveryOrders: null}), null);

const values = new Map([['unrelated', 'keep']]);
const storage = {
  get length() { return values.size; },
  key: index => [...values.keys()][index],
  getItem: key => values.get(key),
  setItem: (key, value) => values.set(key, value),
  removeItem: key => values.delete(key),
};
const originalTab = createDemandStore(storage);
const anotherTab = createDemandStore(storage);
assert.deepEqual(originalTab.read(), {entries: [], durable: true, unreadable: false});
assert.equal(originalTab.save(first), 'ok');
assert.equal(anotherTab.save(second), 'ok');
assert.equal(originalTab.save({...first, walkIns: 99}), 'duplicate');
assert.deepEqual(originalTab.read().entries, [first, second]);
const corrected = {...first, walkIns: 13};
assert.equal(anotherTab.save(corrected, first), 'ok');
assert.equal(originalTab.remove(first), 'changed');
assert.equal(originalTab.remove(corrected), 'ok');
assert.deepEqual(anotherTab.read().entries, [second]);
assert.equal(originalTab.save(corrected), 'ok');
assert.deepEqual(createDemandStore(storage).read().entries, [second, corrected]);
assert.equal(values.get('unrelated'), 'keep');

const targets = createDemandTargetStore(storage);
const pickupTarget = {channel: 'paidPreorders', count: 25};
assert.equal(targets.read('belmont'), null);
assert.equal(targets.save('belmont', pickupTarget), true);
assert.deepEqual(createDemandTargetStore(storage).read('belmont'), pickupTarget);
assert.equal(targets.read('raven'), null);
assert.deepEqual(originalTab.read(), {entries: [second, corrected], durable: true, unreadable: false});
targets.save('belmont', null);
assert.equal(createDemandTargetStore(storage).read('belmont'), null);
const blockedTargets = createDemandTargetStore({...storage, setItem() { throw new Error('Storage quota'); }});
assert.equal(blockedTargets.save('belmont', pickupTarget), false);
assert.deepEqual(blockedTargets.read('belmont'), pickupTarget);

const pickupDay = (day, paidPreorders) => ({...first, date: `2026-11-${day}`, paidPreorders});
assert.equal(assessDemandTarget([], null), null);
assert.equal(assessDemandTarget([], {...pickupTarget, count: 0}), null);
assert.equal(assessDemandTarget([], {...pickupTarget, channel: 'constructor'}), null);
assert.deepEqual(assessDemandTarget([], pickupTarget), {days: [], next: 'repeat'});
assert.deepEqual(assessDemandTarget([pickupDay(29, null), pickupDay(28, 0)], pickupTarget),
  {days: [{date: '2026-11-28', count: 0}], next: 'repeat'});
assert.equal(assessDemandTarget([pickupDay(20, 8), pickupDay(27, 10)], pickupTarget).next, 'look');
assert.equal(assessDemandTarget([pickupDay(20, 25), pickupDay(27, 26)], pickupTarget).next, 'broker');
assert.equal(assessDemandTarget([pickupDay(20, 28), pickupDay(27, 10)], pickupTarget).next, 'repeat');
assert.deepEqual(assessDemandTarget([pickupDay(20, 8), pickupDay(27, 28), pickupDay(25, 26), pickupDay(28, null)], pickupTarget),
  {days: [{date: '2026-11-27', count: 28}, {date: '2026-11-25', count: 26}], next: 'broker'});

values.set('site-scout-demand-v1:cary-place:2026-11-29', 'corrupt');
assert.deepEqual(createDemandStore(storage).read(), {entries: [second, corrected], durable: true, unreadable: true});

const blocked = createDemandStore({...storage, setItem() { throw new Error('Storage quota'); }});
const third = {...first, date: '2026-11-28'};
assert.equal(blocked.save(third), 'ok');
assert.deepEqual(blocked.read(), {entries: [second, corrected, third], durable: false, unreadable: true});
assert.deepEqual(createDemandStore(storage).read().entries, [second, corrected]);

assert.equal(demandCsv([first, second], [{id: 'belmont', name: 'Shop, "West"'}, {id: 'raven', name: '=1+2'}]),
  '"Storefront","Date","Walk-ins","Paid preorders","Delivery orders"\r\n' +
  '"Shop, ""West""","2026-11-29","12","","0"\r\n' +
  '"\'=1+2","2026-11-29","","3","5"\r\n');

console.log('Demand log checks passed.');

import assert from 'node:assert/strict';
import test from 'node:test';
import { assetLevel } from './asset-rules.ts';

test('assetLevel uses floor(log2(asset / 100))', () => {
    assert.equal(assetLevel(0), 0);
    assert.equal(assetLevel(99), 0);
    assert.equal(assetLevel(100), 0);
    assert.equal(assetLevel(199), 0);
    assert.equal(assetLevel(200), 1);
    assert.equal(assetLevel(399), 1);
    assert.equal(assetLevel(400), 2);
    assert.equal(assetLevel(800), 3);
    assert.equal(assetLevel(1600), 4);
    assert.equal(assetLevel(-500), 0);
});

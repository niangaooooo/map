const assert = require('assert');
const fs = require('fs');
const path = require('path');

function loadJson(relativePath) {
  const filePath = path.join(__dirname, '..', relativePath);
  const content = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(content);
}

function validateMarker(marker) {
  assert.strictEqual(typeof marker.id, 'string', 'marker.id should be a string');
  assert(marker.id.trim().length > 0, 'marker.id should not be empty');

  assert(['text', 'icon', 'line', 'circle'].includes(marker.type), `Unexpected marker type: ${marker.type}`);
  assert.strictEqual(typeof marker.lat, 'number', 'marker.lat should be a number');
  assert.strictEqual(typeof marker.lng, 'number', 'marker.lng should be a number');

  if (marker.type === 'icon' || marker.type === 'text') {
    assert.strictEqual(typeof marker.title, 'string', 'marker.title should be a string');
  }

  assert(Array.isArray(marker.categories), 'marker.categories should be an array');
  const uniqueCategories = new Set(marker.categories);
  assert.strictEqual(uniqueCategories.size, marker.categories.length, 'marker.categories should not contain duplicates');

  if (marker.color) {
    assert(/^#([0-9a-fA-F]{3}){1,2}$/.test(marker.color), `Invalid color value: ${marker.color}`);
  }
}

function validateCategoryVisibility(categories, visibility) {
  categories.forEach((category) => {
    assert.strictEqual(typeof visibility[category], 'boolean', `Visibility missing for category ${category}`);
  });
}

function runAssertions(data, label) {
  assert(Array.isArray(data.markers), `${label}: markers should be an array`);
  data.markers.forEach(validateMarker);

  assert(Array.isArray(data.categories), `${label}: categories should be an array`);
  assert(data.categories.length > 0, `${label}: categories should not be empty`);

  assert.strictEqual(typeof data.categoryVisibility, 'object', `${label}: categoryVisibility should be an object`);
  validateCategoryVisibility(data.categories, data.categoryVisibility);

  assert.strictEqual(typeof data.lastUpdate, 'string', `${label}: lastUpdate should be an ISO string`);
}

const primaryData = loadJson('markers_data.json');
runAssertions(primaryData, 'markers_data.json');

const fixtureData = loadJson('test_data.json');
runAssertions(fixtureData, 'test_data.json');

console.log('All marker data checks passed.');

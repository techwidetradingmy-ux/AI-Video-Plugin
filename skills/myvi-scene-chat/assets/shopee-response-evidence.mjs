const maxScripts = 32;
const maxNodes = 8_000;
const maxDepth = 16;
const maxLocations = 4;
const nameKeys = ['productName', 'name', 'title'];
const imageKeys = ['productImage', 'image', 'images'];
const publicPathKeys = new Set([
  'data', 'page', 'props', 'pageProps', 'state', 'initialState', 'result',
  'response', 'payload', 'product', 'products', 'item', 'items', 'listing',
  'itemDetail', 'productDetail', 'item_basic', 'itemInfo', 'entities',
]);

function idString(value) {
  if (typeof value === 'string' && /^\d+$/.test(value)) return value;
  if (Number.isSafeInteger(value) && value >= 0) return String(value);
}

function supportedImageField(value, validateImageUrl) {
  const entries = Array.isArray(value) ? value.slice(0, 12) : [value];
  return entries.some(entry => {
    const url = typeof entry === 'string' ? entry : entry?.url ?? entry?.contentUrl;
    if (typeof url !== 'string') return false;
    try {
      validateImageUrl(url);
      return true;
    } catch {
      return false;
    }
  });
}

// Inspect only inert JSON in the already-read HTML. Report known field names
// and locations, never page values, HTML, arbitrary keys or image URLs.
export function inspectEmbeddedListingEvidence(html, {shopId, itemId, validateImageUrl}) {
  const summary = {
    jsonBlocks: 0, malformedBlocks: 0, matchingRecords: 0,
    matchingRecordsWithName: 0, matchingRecordsWithImageField: 0,
    matchingRecordsWithSupportedImageUrl: 0, matchingRecordsWithBoth: 0,
    truncated: false, locations: [],
  };
  let nodes = 0;
  for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/(?:^|\s)type\s*=\s*(?:"application\/json"|'application\/json'|application\/json(?=\s|$))/i.test(attributes)) continue;
    if (summary.jsonBlocks >= maxScripts || nodes >= maxNodes) {
      summary.truncated = true;
      break;
    }
    summary.jsonBlocks++;
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      summary.malformedBlocks++;
      continue;
    }
    const stack = [{record:parsed, path:'$', depth:0}];
    while (stack.length && nodes < maxNodes) {
      const {record, path, depth} = stack.pop();
      if (!record || typeof record !== 'object') continue;
      nodes++;
      const isArray = Array.isArray(record);
      const matchingIds = !isArray && idString(record.shopId ?? record.shop_id ?? record.shopid) === shopId &&
        idString(record.itemId ?? record.item_id ?? record.itemid) === itemId;
      if (matchingIds) {
        const nameFields = nameKeys.filter(key => typeof record[key] === 'string' && record[key].trim());
        const imageFields = imageKeys.filter(key => record[key] && (!Array.isArray(record[key]) || record[key].length));
        const supportedImageFields = imageFields.filter(key => supportedImageField(record[key], validateImageUrl));
        summary.matchingRecords++;
        if (nameFields.length) summary.matchingRecordsWithName++;
        if (imageFields.length) summary.matchingRecordsWithImageField++;
        if (supportedImageFields.length) summary.matchingRecordsWithSupportedImageUrl++;
        if (nameFields.length && supportedImageFields.length) summary.matchingRecordsWithBoth++;
        const location = {jsonBlock:summary.jsonBlocks, path, nameFields, imageFields, supportedImageFields};
        if (summary.locations.length < maxLocations) {
          summary.locations.push(location);
        } else if (nameFields.length && supportedImageFields.length) {
          const incomplete = summary.locations.findIndex(entry => !entry.nameFields.length || !entry.supportedImageFields.length);
          if (incomplete >= 0) summary.locations[incomplete] = location;
        }
      }
      Object.entries(record).forEach(([key, value], index) => {
        if (!value || typeof value !== 'object') return;
        if (depth === maxDepth || nodes + stack.length >= maxNodes) {
          summary.truncated = true;
          return;
        }
        // Unknown property names can contain user-supplied data. Use their
        // position in the object instead of copying them into logs.
        const segment = isArray ? `[${index}]` : publicPathKeys.has(key) ? `.${key}` : `.#${index + 1}`;
        stack.push({record:value, path:path + segment, depth:depth + 1});
      });
    }
    if (stack.length) summary.truncated = true;
  }
  let result = 'no_matching_record_in_checked_fields';
  if (summary.matchingRecordsWithBoth) result = 'matching_embedded_candidate_found';
  else if (summary.truncated || summary.malformedBlocks) result = 'evidence_scan_incomplete';
  else if (summary.matchingRecords) result = 'matching_embedded_record_incomplete';
  return {result, ...summary};
}
